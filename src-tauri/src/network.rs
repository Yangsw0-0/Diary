use crate::{diary_storage, error::AppError, keychain, sidecars, workspace::WorkspaceState};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Read, Write},
    net::{IpAddr, ToSocketAddrs},
    process::{Command, Stdio},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};
use tauri::{State, ipc::Channel};
use url::Url;

type Cancellation = Arc<AtomicBool>;
#[derive(Default)]
pub struct NetworkState {
    jobs: Mutex<HashMap<String, Cancellation>>,
    cancelled: Mutex<HashMap<String, Instant>>,
    locations: Mutex<Option<Instant>>,
}
const LIMIT: u64 = 5 * 1024 * 1024;
const TMDB_BASE: &str = "https://api.themoviedb.org/3";

fn error(code: &'static str, message: &'static str) -> AppError {
    AppError::new(code, message)
}
fn invalid() -> AppError {
    error("invalid_network", "服务地址、模型或请求参数无效")
}

fn endpoint(raw: &str) -> Result<Url, AppError> {
    let url = Url::parse(raw.trim()).map_err(|_| invalid())?;
    if url.scheme() != "https"
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || url.query().is_some()
        || !url.host_str().is_some_and(|h| {
            h.contains('.') && h.parse::<IpAddr>().is_err() && !h.ends_with(".local")
        })
    {
        return Err(invalid());
    }
    Ok(url)
}
fn credential(id: &str, url: &Url) -> Result<String, AppError> {
    if !sidecars::valid_id(id) && id != "tmdb" {
        return Err(invalid());
    }
    Ok(diary_storage::revision(
        format!("{id}|{}", url.as_str().trim_end_matches('/')).as_bytes(),
    ))
}

#[tauri::command]
pub async fn credential_status(id: String, base: String) -> Result<bool, AppError> {
    let account = credential(&id, &endpoint(&base)?)?;
    tauri::async_runtime::spawn_blocking(move || keychain::exists(&account))
        .await
        .map_err(|_| invalid())?
}
#[tauri::command]
pub async fn change_credential(
    id: String,
    base: String,
    secret: Option<String>,
) -> Result<(), AppError> {
    let account = credential(&id, &endpoint(&base)?)?;
    if secret
        .as_ref()
        .is_some_and(|s| s.is_empty() || s.len() > 4096 || !s.bytes().all(|b| b.is_ascii_graphic()))
    {
        return Err(invalid());
    }
    tauri::async_runtime::spawn_blocking(move || keychain::change(&account, secret.as_deref()))
        .await
        .map_err(|_| invalid())?
}

fn public_address(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(a) => {
            let [first, second, third, _] = a.octets();
            !(a.is_private()
                || a.is_loopback()
                || a.is_link_local()
                || a.is_multicast()
                || a.is_broadcast()
                || first == 0
                || first >= 224
                || (first == 100 && (64..128).contains(&second))
                || (first == 192 && second == 0 && (third == 0 || third == 2))
                || (first == 198
                    && (second == 18 || second == 19 || (second == 51 && third == 100)))
                || (first == 203 && second == 0 && third == 113))
        }
        IpAddr::V6(a) => {
            let parts = a.segments();
            // Only broadly routed unicast, excluding tunnels and documentation subnets.
            parts[0] & 0xe000 == 0x2000
                && parts[0] != 0x2002
                && !(parts[0] == 0x2001 && (parts[1] <= 0x01ff || parts[1] == 0x0db8))
        }
    }
}

fn status_error(status: u16) -> AppError {
    match status {
        401 | 403 => error("auth", "服务拒绝了访问，请核对密钥、端点与模型权限"),
        429 => error("rate_limit", "服务已限流，请稍后手动重试"),
        400 | 413 | 422 => error("request", "服务拒绝了请求，请核对模型或缩短上下文"),
        300..=399 => error("redirect", "服务返回重定向，请填写最终 HTTPS 端点"),
        404 => error("not_found", "找不到服务端点、模型或搜索结果"),
        _ => error("network", "服务返回错误，请稍后重试"),
    }
}

fn read_response<R: Read, T>(
    reader: R,
    receive: impl FnOnce(BufReader<std::io::Take<R>>) -> Result<T, AppError>,
) -> Result<T, AppError> {
    let mut reader = BufReader::new(reader.take(LIMIT + 1));
    let mut line = String::new();
    loop {
        line.clear();
        reader
            .read_line(&mut line)
            .map_err(|_| error("network", "无法读取服务响应"))?;
        let status = line
            .split_whitespace()
            .nth(1)
            .and_then(|s| s.parse::<u16>().ok())
            .filter(|_| line.starts_with("HTTP/"))
            .ok_or_else(|| error("network", "服务未返回有效响应"))?;
        loop {
            line.clear();
            let n = reader
                .read_line(&mut line)
                .map_err(|_| error("network", "无法读取服务响应头"))?;
            if n == 0 || n > 16_384 {
                return Err(error("network", "服务响应头无效"));
            }
            if line.trim().is_empty() {
                break;
            }
        }
        if (100..200).contains(&status) {
            continue;
        }
        if !(200..300).contains(&status) {
            return Err(status_error(status));
        }
        return receive(reader);
    }
}

fn transport<T: Send>(
    url: Url,
    secret: Option<&str>,
    body: Option<&Value>,
    cancel: &AtomicBool,
    receive: impl FnOnce(BufReader<std::io::Take<std::process::ChildStdout>>) -> Result<T, AppError>
    + Send,
) -> Result<T, AppError> {
    let host = url.host_str().ok_or_else(invalid)?;
    let port = url.port_or_known_default().ok_or_else(invalid)?;
    let ips = (host, port)
        .to_socket_addrs()
        .map_err(|_| error("network", "无法解析服务域名"))?
        .map(|a| a.ip())
        .collect::<Vec<_>>();
    // macOS can run a TUN resolver that gives public DNS names a virtual
    // RFC 2544 address. The HTTPS client still verifies the configured hostname.
    let virtual_dns = !ips.is_empty()
        && ips.iter().all(
            |ip| matches!(ip,IpAddr::V4(a) if a.octets()[0]==198 && matches!(a.octets()[1],18|19)),
        );
    if ips.is_empty() || (!virtual_dns && ips.iter().any(|ip| !public_address(*ip))) {
        return Err(error("network", "端点必须解析到公网地址"));
    }
    let addresses = ips
        .iter()
        .map(|ip| match ip {
            IpAddr::V4(a) => a.to_string(),
            IpAddr::V6(a) => format!("[{a}]"),
        })
        .collect::<Vec<_>>()
        .join(",");
    if cancel.load(Ordering::Relaxed) {
        return Err(error("cancelled", "请求已停止"));
    }
    let mut child = Command::new("/usr/bin/curl")
        .args([
            "-q",
            "--silent",
            "--no-buffer",
            "--include",
            "--proto",
            "=https",
            "--noproxy",
            "*",
            "--connect-timeout",
            "12",
            "--max-time",
            "120",
            "--max-filesize",
            "5242880",
            "--user-agent",
            "Diary/1.13 (https://github.com/Yangsw0-0/Diary)",
            "--resolve",
            &format!("{host}:{port}:{addresses}"),
            "--config",
            "-",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| error("network", "无法启动系统 HTTPS 客户端"))?;
    let mut config = format!("url = {}\n", json!(url.as_str()));
    if let Some(key) = secret {
        config.push_str(&format!(
            "header = {}\n",
            json!(format!("Authorization: Bearer {key}"))
        ));
    }
    if let Some(body) = body {
        config.push_str(&format!(
            "header = \"Content-Type: application/json\"\ndata-binary = {}\n",
            json!(body.to_string())
        ));
    }
    let written = child
        .stdin
        .take()
        .ok_or_else(invalid)?
        .write_all(config.as_bytes());
    if written.is_err() {
        let _ = child.kill();
        let _ = child.wait();
        return Err(error("network", "无法发送请求"));
    }
    let stdout = child.stdout.take().ok_or_else(invalid)?;
    std::thread::scope(|scope| {
        let output = scope.spawn(move || read_response(stdout, receive));
        while !output.is_finished() {
            if cancel.load(Ordering::Relaxed) {
                let _ = child.kill();
                let _ = child.wait();
                return Err(error("cancelled", "请求已停止"));
            }
            std::thread::sleep(Duration::from_millis(30));
        }
        let _ = child.kill();
        let status = child.wait().ok().and_then(|s| s.code());
        let result = output
            .join()
            .map_err(|_| error("network", "读取服务响应失败"))?;
        if status == Some(28) {
            return Err(error("timeout", "服务响应超时"));
        }
        result
    })
}

fn json_body(mut stream: impl Read) -> Result<Value, AppError> {
    let mut bytes = Vec::new();
    stream
        .read_to_end(&mut bytes)
        .map_err(|_| error("network", "无法读取响应"))?;
    if bytes.len() as u64 >= LIMIT {
        return Err(error("network", "服务响应超出体积限制"));
    }
    serde_json::from_slice(&bytes).map_err(|_| error("network", "响应格式无效或网络中断"))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelRequest {
    id: String,
    base: String,
    protocol: String,
    model: String,
    stream: bool,
    messages: Vec<Prompt>,
}
#[derive(Serialize, Deserialize)]
struct Prompt {
    role: String,
    content: String,
}
#[derive(Clone, Serialize)]
pub struct Delta {
    text: String,
}

fn service_path(base: &Url, suffix: &str) -> Result<Url, AppError> {
    Url::parse(&format!("{}/{suffix}", base.as_str().trim_end_matches('/'))).map_err(|_| invalid())
}
fn body_for(input: &ModelRequest) -> Result<Value, AppError> {
    if input.model.trim().is_empty()
        || input.model.len() > 180
        || input.messages.len() > 512
        || input
            .messages
            .iter()
            .map(|m| m.content.len())
            .sum::<usize>()
            > 800_000
        || input
            .messages
            .iter()
            .any(|m| !["system", "user", "assistant"].contains(&m.role.as_str()))
    {
        return Err(invalid());
    }
    match input.protocol.as_str() {
        "responses" => Ok(
            json!({"model": input.model,"input": input.messages,"stream":input.stream,"store":false}),
        ),
        "chat" => Ok(json!({"model": input.model,"messages":input.messages,"stream":input.stream})),
        _ => Err(invalid()),
    }
}

fn stream_text(
    reader: impl BufRead,
    responses: bool,
    mut emit: impl FnMut(String) -> Result<(), AppError>,
) -> Result<(), AppError> {
    let mut event = String::new();
    for line in reader.lines() {
        let line = line.map_err(|_| error("network", "流式响应中断"))?;
        if let Some(data) = line.strip_prefix("data:") {
            if !event.is_empty() {
                event.push('\n');
            }
            event.push_str(data.strip_prefix(' ').unwrap_or(data));
            if event.len() > 1_000_000 {
                return Err(error("network", "流式事件过大"));
            }
        } else if line.is_empty() && !event.is_empty() {
            if !responses && event == "[DONE]" {
                return Ok(());
            }
            let value: Value =
                serde_json::from_str(&event).map_err(|_| error("network", "流式响应格式无效"))?;
            event.clear();
            let kind = value["type"].as_str().unwrap_or_default();
            if responses && kind == "response.completed" {
                return Ok(());
            }
            if matches!(kind, "response.failed" | "response.incomplete" | "error")
                || value.get("error").is_some()
                || matches!(
                    value["choices"][0]["finish_reason"].as_str(),
                    Some("length" | "content_filter")
                )
            {
                return Err(error("request", "模型响应未完成，可缩短上下文后重试"));
            }
            let delta = if responses {
                if !matches!(
                    kind,
                    "response.output_text.delta" | "response.refusal.delta"
                ) {
                    continue;
                }
                value["delta"].as_str()
            } else {
                value["choices"][0]["delta"]["content"].as_str()
            };
            if let Some(text) = delta {
                emit(text.to_owned())?;
            }
        }
    }
    Err(error("network", "流式响应在完成前中断"))
}

fn response_text(value: &Value, responses: bool) -> Result<String, AppError> {
    if value.get("error").is_some()
        || value["status"] == "incomplete"
        || matches!(
            value["choices"][0]["finish_reason"].as_str(),
            Some("length" | "content_filter")
        )
    {
        return Err(error("request", "模型响应未完成"));
    }
    let text = if responses {
        value["output"]
            .as_array()
            .into_iter()
            .flatten()
            .flat_map(|item| item["content"].as_array().into_iter().flatten())
            .filter_map(|part| part["text"].as_str().or_else(|| part["refusal"].as_str()))
            .collect::<Vec<_>>()
            .join("\n")
    } else {
        value["choices"][0]["message"]["content"]
            .as_str()
            .unwrap_or_default()
            .to_owned()
    };
    if text.is_empty() {
        Err(error("network", "服务未返回可阅读的回答"))
    } else {
        Ok(text)
    }
}
fn start(network: &NetworkState, id: &str) -> Result<Cancellation, AppError> {
    let mut jobs = network.jobs.lock().map_err(|_| invalid())?;
    if !sidecars::valid_id(id) || jobs.contains_key(id) || jobs.len() >= 8 {
        return Err(invalid());
    }
    let mut cancelled = network.cancelled.lock().map_err(|_| invalid())?;
    cancelled.retain(|_, t| t.elapsed() < Duration::from_secs(15));
    let cancel = Arc::new(AtomicBool::new(cancelled.remove(id).is_some()));
    jobs.insert(id.to_owned(), cancel.clone());
    Ok(cancel)
}
fn finish(network: &NetworkState, id: &str) {
    if let Ok(mut jobs) = network.jobs.lock() {
        jobs.remove(id);
    }
}
#[tauri::command]
pub fn cancel_network(network: State<'_, NetworkState>, request_id: String) {
    if !sidecars::valid_id(&request_id) {
        return;
    }
    if let Ok(jobs) = network.jobs.lock() {
        if let Some(job) = jobs.get(&request_id) {
            job.store(true, Ordering::Relaxed);
        } else if let Ok(mut cancelled) = network.cancelled.lock() {
            cancelled.retain(|_, t| t.elapsed() < Duration::from_secs(15));
            if cancelled.len() < 64 {
                cancelled.insert(request_id, Instant::now());
            }
        }
    }
}

#[tauri::command]
pub async fn send_echo(
    state: State<'_, WorkspaceState>,
    network: State<'_, NetworkState>,
    root: String,
    request_id: String,
    input: ModelRequest,
    channel: Channel<Delta>,
) -> Result<(), AppError> {
    state.with_root(|selected| sidecars::same_root(selected, &root))?;
    let base = endpoint(&input.base)?;
    let account = credential(&input.id, &base)?;
    let responses = input.protocol == "responses";
    let url = service_path(
        &base,
        if responses {
            "responses"
        } else {
            "chat/completions"
        },
    )?;
    let body = body_for(&input)?;
    let cancel = start(&network, &request_id)?;
    let result = tauri::async_runtime::spawn_blocking(move || {
        if cancel.load(Ordering::Relaxed) {
            return Err(error("cancelled", "请求已停止"));
        }
        let secret = keychain::get(&account)?
            .ok_or_else(|| error("auth", "请先在设置中配置此端点的密钥"))?;
        let mut size = 0;
        let mut emit = |text: String| {
            size += text.len();
            if size > 1_500_000 {
                return Err(error("network", "模型回答超出保存限制"));
            }
            channel
                .send(Delta { text })
                .map_err(|_| error("cancelled", "回答窗口已关闭"))
        };
        transport(url, Some(&secret), Some(&body), &cancel, |reader| {
            if input.stream {
                stream_text(reader, responses, emit)
            } else {
                emit(response_text(&json_body(reader)?, responses)?)
            }
        })
    })
    .await;
    finish(&network, &request_id);
    result.map_err(|_| invalid())?
}

#[tauri::command]
pub async fn list_echo_models(id: String, base: String) -> Result<Vec<String>, AppError> {
    let base = endpoint(&base)?;
    let account = credential(&id, &base)?;
    tauri::async_runtime::spawn_blocking(move || {
        let secret =
            keychain::get(&account)?.ok_or_else(|| error("auth", "请先配置该端点的密钥"))?;
        let value = transport(
            service_path(&base, "models")?,
            Some(&secret),
            None,
            &AtomicBool::new(false),
            json_body,
        )?;
        let list = value["data"]
            .as_array()
            .ok_or_else(|| error("network", "此服务未提供模型列表"))?;
        Ok(list
            .iter()
            .filter_map(|m| {
                m["id"]
                    .as_str()
                    .filter(|v| v.len() <= 180)
                    .map(str::to_owned)
            })
            .take(500)
            .collect())
    })
    .await
    .map_err(|_| invalid())?
}

#[derive(Serialize)]
struct Candidate {
    title: String,
    year: String,
    detail: String,
    rating: String,
    url: String,
    cover: String,
    city: Option<City>,
}

#[derive(Serialize)]
struct City {
    id: String,
    name: String,
}
fn field(v: &Value, key: &str) -> String {
    v[key]
        .as_str()
        .unwrap_or_default()
        .chars()
        .take(600)
        .collect()
}
fn year(v: &Value, key: &str) -> String {
    field(v, key).chars().take(4).collect()
}
fn number(v: &Value, key: &str) -> String {
    v[key]
        .as_f64()
        .map(|n| format!("{n:.1}"))
        .unwrap_or_default()
}

fn candidates(provider: &str, json: &Value) -> Vec<Candidate> {
    let list = match provider {
        "movie" | "game" | "place" => &json["results"],
        "anime" => &json["data"]["Page"]["media"],
        "book" => &json["docs"],
        _ => json,
    };
    list.as_array()
        .into_iter()
        .flatten()
        .take(25)
        .filter_map(|v| {
            let result = match provider {
                "movie" => Candidate {
                    city: None,
                    title: field(v, "title"),
                    year: year(v, "release_date"),
                    detail: field(v, "original_title"),
                    rating: number(v, "vote_average"),
                    url: format!("https://www.themoviedb.org/movie/{}", v["id"].as_u64()?),
                    cover: v["poster_path"]
                        .as_str()
                        .filter(|p| {
                            p.starts_with('/')
                                && !p.chars().skip(1).any(|c| {
                                    !c.is_ascii_alphanumeric() && c != '.' && c != '_' && c != '-'
                                })
                        })
                        .map(|p| format!("https://image.tmdb.org/t/p/w342{p}"))
                        .unwrap_or_default(),
                },
                "anime" => Candidate {
                    city: None,
                    title: v["title"]["native"]
                        .as_str()
                        .or_else(|| v["title"]["romaji"].as_str())?
                        .to_owned(),
                    year: v["seasonYear"]
                        .as_u64()
                        .map(|n| n.to_string())
                        .unwrap_or_default(),
                    detail: field(&v["title"], "romaji"),
                    rating: number(v, "averageScore"),
                    url: format!("https://anilist.co/anime/{}", v["id"].as_u64()?),
                    cover: field(&v["coverImage"], "medium"),
                },
                "book" => Candidate {
                    city: None,
                    title: field(v, "title"),
                    year: v["first_publish_year"]
                        .as_i64()
                        .map(|n| n.to_string())
                        .unwrap_or_default(),
                    detail: v["author_name"][0].as_str().unwrap_or_default().to_owned(),
                    rating: String::new(),
                    url: format!(
                        "https://openlibrary.org{}",
                        v["key"]
                            .as_str()?
                            .strip_prefix("/works/")
                            .map(|n| format!("/works/{n}"))?
                    ),
                    cover: v["cover_i"]
                        .as_u64()
                        .map(|id| {
                            format!("https://covers.openlibrary.org/b/id/{id}-M.jpg?default=false")
                        })
                        .unwrap_or_default(),
                },
                "game"
                    if v["genres"]
                        .as_array()?
                        .iter()
                        .any(|genre| genre == "Games" || genre == "游戏") =>
                {
                    Candidate {
                        title: field(v, "trackName"),
                        city: None,
                        year: year(v, "releaseDate"),
                        detail: field(v, "artistName"),
                        rating: number(v, "averageUserRating"),
                        url: field(v, "trackViewUrl"),
                        cover: String::new(),
                    }
                }
                "place" => {
                    let id = v["id"].as_u64()?;
                    let title = field(v, "name");
                    let city = field(v, "feature_code").starts_with("PPL").then(|| City {
                        id: format!("geonames:{id}"),
                        name: title.clone(),
                    });
                    let detail = ["admin2", "admin1", "country"]
                        .iter()
                        .map(|key| field(v, key))
                        .filter(|value| !value.is_empty())
                        .collect::<Vec<_>>()
                        .join(" · ");
                    Candidate {
                        title,
                        city,
                        detail,
                        year: String::new(),
                        rating: String::new(),
                        cover: String::new(),
                        url: format!("https://www.geonames.org/{id}"),
                    }
                }
                _ => return None,
            };
            (!result.title.is_empty()).then_some(result)
        })
        .collect()
}

fn search(provider: &str, query: &str, cancel: &AtomicBool) -> Result<Vec<Candidate>, AppError> {
    let (base, key) = match provider {
        "movie" => ("https://api.themoviedb.org/3/search/movie", "query"),
        "anime" => ("https://graphql.anilist.co", ""),
        "book" => ("https://openlibrary.org/search.json", "q"),
        "game" => ("https://itunes.apple.com/search", "term"),
        "place" => ("https://geocoding-api.open-meteo.com/v1/search", "name"),
        _ => return Err(invalid()),
    };
    let mut url = endpoint(base)?;
    let mut body = None;
    let secret = if provider == "movie" {
        Some(
            keychain::get(&credential("tmdb", &endpoint(TMDB_BASE)?)?)?
                .ok_or_else(|| error("auth", "请在 AI 服务设置页配置 TMDB 读取令牌"))?,
        )
    } else {
        None
    };
    if !key.is_empty() {
        url.query_pairs_mut().append_pair(key, query);
    }
    match provider {
        "movie" => {
            url.query_pairs_mut()
                .append_pair("include_adult", "false")
                .append_pair("language", "zh-CN");
        }
        "anime" => {
            body = Some(
                json!({"query":"query ($name: String) { Page(page: 1, perPage: 12) { media(search: $name, type: ANIME, isAdult: false) { id title { native romaji } seasonYear averageScore coverImage { medium } } } }","variables":{"name":query}}),
            )
        }
        "book" => {
            url.query_pairs_mut()
                .append_pair("limit", "12")
                .append_pair("fields", "key,title,author_name,first_publish_year,cover_i");
        }
        "game" => {
            url.query_pairs_mut()
                .append_pair("entity", "software")
                .append_pair("country", "CN")
                .append_pair("limit", "24");
        }
        "place" => {
            url.query_pairs_mut()
                .append_pair("count", "10")
                .append_pair("language", "zh");
        }
        _ => (),
    }
    let value = transport(url, secret.as_deref(), body.as_ref(), cancel, json_body)?;
    if value.get("errors").is_some() {
        return Err(error("network", "搜索服务返回错误"));
    }
    Ok(candidates(provider, &value))
}
#[tauri::command]
pub async fn search_footprints(
    network: State<'_, NetworkState>,
    provider: String,
    query: String,
    request_id: String,
) -> Result<Value, AppError> {
    let query = query.trim().to_owned();
    if query.is_empty() || query.chars().count() > 200 {
        return Err(invalid());
    }
    if provider == "place" {
        let mut last = network.locations.lock().map_err(|_| invalid())?;
        if last.is_some_and(|t| t.elapsed() < Duration::from_secs(1)) {
            return Err(status_error(429));
        }
        *last = Some(Instant::now());
    }
    let cancel = start(&network, &request_id)?;
    let result = tauri::async_runtime::spawn_blocking(move || {
        search(&provider, &query, &cancel).map(|rows| json!(rows))
    })
    .await;
    finish(&network, &request_id);
    result.map_err(|_| invalid())?
}

#[tauri::command]
pub async fn preview_search_cover(url: String) -> Result<tauri::ipc::Response, AppError> {
    let mut cover = Url::parse(&url).map_err(|_| invalid())?;
    let query = cover.query().map(str::to_owned);
    cover.set_query(None);
    let mut cover = endpoint(cover.as_str())?;
    let host = cover.host_str().ok_or_else(invalid)?;
    if !matches!(
        host,
        "image.tmdb.org" | "covers.openlibrary.org" | "s4.anilist.co" | "img.anili.st"
    ) {
        return Err(invalid());
    }
    if host == "covers.openlibrary.org" && query.as_deref() == Some("default=false") {
        cover.set_query(query.as_deref());
    }
    tauri::async_runtime::spawn_blocking(move || {
        transport(cover, None, None, &AtomicBool::new(false), |reader| {
            let mut bytes = Vec::new();
            reader
                .take(750_001)
                .read_to_end(&mut bytes)
                .map_err(|_| invalid())?;
            if bytes.len() > 750_000 {
                return Err(invalid());
            }
            if !crate::image_bounds::verified_image(&bytes, 2048) {
                return Err(invalid());
            }
            Ok(tauri::ipc::Response::new(bytes))
        })
    })
    .await
    .map_err(|_| invalid())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "calls public metadata services with synthetic query names"]
    fn public_search_adapters_are_reachable() {
        let results = [
            ("anime", "Cowboy Bebop"),
            ("book", "Pride and Prejudice"),
            ("game", "Minecraft"),
            ("place", "Paris, France"),
        ]
        .map(|(provider, query)| {
            let result = search(provider, query, &AtomicBool::new(false));
            match &result {
                Ok(rows) => eprintln!("{provider}: {} results", rows.len()),
                Err(error) => eprintln!("{provider}: {} / {}", error.code, error.message),
            }
            result.is_ok_and(|rows| !rows.is_empty())
        });
        assert!(results.into_iter().all(|result| result));
    }
    #[test]
    fn endpoints_and_credential_recipient_are_bound() {
        assert!(endpoint("http://example.com").is_err());
        assert!(endpoint("https://user@example.com").is_err());
        assert!(endpoint("https://127.0.0.1").is_err());
        assert!(!public_address("::ffff:127.0.0.1".parse().unwrap()));
        let id = "123456789abc";
        assert_ne!(
            credential(id, &endpoint("https://example.com/v1").unwrap()).unwrap(),
            credential(id, &endpoint("https://example.org/v1").unwrap()).unwrap(),
        );
    }
    #[test]
    fn streams_cjk_and_rejects_truncation_and_limits() {
        for responses in [false, true] {
            let stream = if responses {
                "data: {\"type\":\"response.output_text.delta\",\"delta\":\"中文\"}\r\n\r\ndata: {\"type\":\"response.completed\"}\r\n\r\n"
            } else {
                "data: {\"choices\":[{\"delta\":{\"content\":\"中文\"}}]}\n\ndata: [DONE]\n\n"
            };
            let mut text = String::new();
            assert!(
                stream_text(
                    BufReader::with_capacity(2, stream.as_bytes()),
                    responses,
                    |next| {
                        text.push_str(&next);
                        Ok(())
                    }
                )
                .is_ok()
            );
            assert_eq!(text, "中文");
        }
        assert!(stream_text("data: {}\n\n".as_bytes(), false, |_| Ok(())).is_err());
        let result = read_response(
            "HTTP/2 429\r\nRetry-After: 1\r\n\r\n{}".as_bytes(),
            json_body,
        );
        assert_eq!(result.unwrap_err().code, "rate_limit");
    }
}
