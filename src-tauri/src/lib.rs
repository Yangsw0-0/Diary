mod attachment_commands;
mod attachment_storage;
mod cover_assets;
mod diary_commands;
mod diary_storage;
mod error;
mod external_link;
mod fonts;
mod image_bounds;
mod keychain;
mod network;
mod nodes_commands;
mod nodes_storage;
mod platform;
mod preference_backup;
mod sidecars;
mod sparks;
mod storage_report;
mod word_cloud;
mod workspace;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let settings_path = workspace::settings_path(app.handle())
                .map_err(|error| std::io::Error::other(error.message))?;
            app.manage(network::NetworkState::default());
            app.manage(workspace::WorkspaceState::new(settings_path));
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            cover_assets::save_footprint_image,
            cover_assets::read_footprint_image,
            network::credential_status,
            network::change_credential,
            network::send_echo,
            network::cancel_network,
            network::list_echo_models,
            network::search_footprints,
            network::preview_search_cover,
            sidecars::read_sidecar,
            sidecars::save_sidecar,
            sidecars::bind_related_diary,
            sidecars::locate_related_diary,
            sidecars::archive_echo,
            sidecars::list_recoverable_echoes,
            sidecars::read_recoverable_echo,
            fonts::list_fonts,
            fonts::read_font,
            fonts::import_font,
            fonts::remove_font,
            sparks::read_sparks,
            sparks::save_sparks,
            word_cloud::read_word_cloud,
            word_cloud::save_word_cloud,
            workspace::get_workspace_status,
            storage_report::storage_report,
            preference_backup::backup_display_preferences,
            preference_backup::read_display_preferences,
            workspace::choose_diary_root,
            workspace::save_ui_preferences,
            workspace::save_theme,
            nodes_commands::read_nodes,
            nodes_commands::save_nodes,
            nodes_commands::backup_nodes_file,
            diary_commands::list_diaries,
            diary_commands::read_diary,
            diary_commands::save_diary,
            diary_commands::rename_diary,
            diary_commands::trash_diary,
            attachment_commands::import_attachment,
            attachment_commands::preview_attachment,
            attachment_commands::open_attachment,
            external_link::open_external_link,
        ])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
