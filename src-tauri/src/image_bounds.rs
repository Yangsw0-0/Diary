// Inspect dimensions before sending an image to the WebView. Decoding is left to WKWebView.
pub fn verified_image(bytes: &[u8], bound: u32) -> bool {
    dimensions(bytes).is_some_and(|(width, height)| {
        (1..=bound).contains(&width)
            && (1..=bound).contains(&height)
            && u64::from(width) * u64::from(height) <= 32_000_000
    })
}
fn be16(b: &[u8]) -> Option<u32> {
    Some(u16::from_be_bytes(b.try_into().ok()?) as u32)
}
fn be32(b: &[u8]) -> Option<u32> {
    Some(u32::from_be_bytes(b.try_into().ok()?))
}
fn le16(b: &[u8]) -> Option<u32> {
    Some(u16::from_le_bytes(b.try_into().ok()?) as u32)
}
fn le24(b: &[u8]) -> Option<u32> {
    let [a, b, c] = *<&[u8; 3]>::try_from(b).ok()?;
    Some(u32::from_le_bytes([a, b, c, 0]))
}
fn dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR")
        && bytes.ends_with(b"\0\0\0\0IEND\xaeB\x60\x82")
    {
        return Some((be32(bytes.get(16..20)?)?, be32(bytes.get(20..24)?)?));
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return Some((le16(bytes.get(6..8)?)?, le16(bytes.get(8..10)?)?));
    }
    if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        return match bytes.get(12..16)? {
            b"VP8X" => Some((le24(bytes.get(24..27)?)? + 1, le24(bytes.get(27..30)?)? + 1)),
            b"VP8 " if bytes.get(23..26) == Some(b"\x9d\x01\x2a") => Some((
                le16(bytes.get(26..28)?)? & 0x3fff,
                le16(bytes.get(28..30)?)? & 0x3fff,
            )),
            b"VP8L" if bytes.get(20) == Some(&0x2f) => {
                let bits = u32::from_le_bytes(bytes.get(21..25)?.try_into().ok()?);
                Some(((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1))
            }
            _ => None,
        };
    }
    if !bytes.starts_with(b"\xff\xd8") || !bytes.ends_with(b"\xff\xd9") {
        return None;
    }
    let mut at = 2usize;
    while let Some(0xff) = bytes.get(at) {
        at += 1;
        let tag = *bytes.get(at)?;
        at += 1;
        if tag == 0xff {
            at -= 1;
            continue;
        }
        if tag == 0xda || tag == 0xd9 {
            break;
        }
        let length = be16(bytes.get(at..at + 2)?)? as usize;
        if length < 2 || bytes.get(at..at + length).is_none() {
            return None;
        }
        if matches!(tag,0xc0..=0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf) && length >= 8 {
            return Some((
                be16(bytes.get(at + 5..at + 7)?)?,
                be16(bytes.get(at + 3..at + 5)?)?,
            ));
        }
        at += length;
    }
    None
}

#[cfg(test)]
#[test]
fn bounds_known_headers_and_rejects_unrecognized_format() {
    assert!(verified_image(b"GIF89a\x20\0\x30\0", 4096));
    assert!(!verified_image(b"GIF89a\x20\0\x30\x30", 4096));
    assert!(!verified_image(b"<svg onload='x'/>", 4096));
    let jpeg = b"\xff\xd8\xff\xc0\x00\x08\x08\x01\x00\x01\x40\x03\xff\xd9";
    assert!(verified_image(jpeg, 4096));
    assert!(!verified_image(&jpeg[..10], 4096));
}
