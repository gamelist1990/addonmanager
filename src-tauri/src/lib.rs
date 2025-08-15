// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[tauri::command]
fn world_validate(path: &str) -> Result<serde_json::Value, String> {
    use std::path::Path;
    let p = Path::new(path);
    if !p.exists() { return Err("フォルダが存在しません".into()); }
    if !p.is_dir() { return Err("ディレクトリではありません".into()); }
    let levelname_txt = p.join("levelname.txt");
    let has_levelname = levelname_txt.exists() && levelname_txt.is_file();
    // consider a Bedrock world if it has world pack refs or a levelname.txt
    let is_bedrock = has_levelname || p.join("world_behavior_packs.json").exists() || p.join("world_resource_packs.json").exists();
    let world_name = if has_levelname {
        std::fs::read_to_string(&levelname_txt).unwrap_or_default().trim().to_string()
    } else {
        p.file_name().and_then(|s| s.to_str()).unwrap_or("").to_string()
    };
    Ok(serde_json::json!({
        "isBedrock": is_bedrock,
        "worldName": world_name,
        "hasLevelNameTxt": has_levelname
    }))
}

#[tauri::command]
fn world_list_packs(path: &str) -> Result<serde_json::Value, String> {
    use std::{fs, path::PathBuf, collections::HashMap};

    fn read_world_pack_refs(file: &PathBuf) -> std::collections::HashMap<String, serde_json::Value> {
        // Map pack_id -> entry object (allows capturing optional subpack)
        let mut map = std::collections::HashMap::new();
        if let Ok(txt) = fs::read_to_string(file) {
            if let Ok(json) = serde_json::from_str::<serde_json::Value>(&txt) {
                if let Some(arr) = json.as_array() {
                    for item in arr.iter().filter(|i| i.get("pack_id").is_some()) {
                        if let Some(id) = item.get("pack_id").and_then(|v| v.as_str()) {
                            map.insert(id.to_string(), item.clone());
                        }
                    }
                }
            }
        }
        map
    }

    fn read_lang(path: &PathBuf) -> HashMap<String,String> {
        let mut map = HashMap::new();
        if let Ok(txt) = std::fs::read_to_string(path) {
            for line in txt.lines() { if let Some(idx)= line.find('=') { let (k,v) = line.split_at(idx); let v = &v[1..]; map.insert(k.trim().to_string(), v.trim().to_string()); } }
        }
        map
    }

    #[derive(serde::Serialize)]
    struct PackInfo { uuid:String, version: Vec<i64>, version_string:String, name:String, description:String, enabled:bool, path:String, kind:String, modules: serde_json::Value, dependencies: serde_json::Value, icon: Option<String>, size_bytes: u64, selected_subpack: serde_json::Value, raw: serde_json::Value }

    let world = PathBuf::from(path);
    if !world.exists() { return Err("world path not found".into()); }
    let behavior_dir = world.join("behavior_packs");
    let resource_dir = world.join("resource_packs");
    let behavior_refs = read_world_pack_refs(&world.join("world_behavior_packs.json"));
    let resource_refs = read_world_pack_refs(&world.join("world_resource_packs.json"));

    fn scan(dir: &PathBuf, refs: &HashMap<String, serde_json::Value>, kind:&str) -> Vec<PackInfo> {
        let mut out = Vec::new();
        if !dir.exists() { return out; }
        // helper to compute directory size (bytes)
        fn dir_size(p: &PathBuf) -> u64 {
            use std::fs;
            let mut total: u64 = 0;
            if let Ok(md) = fs::metadata(p) {
                if md.is_file() { return md.len(); }
            }
            if let Ok(entries) = fs::read_dir(p) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if let Ok(md) = std::fs::metadata(&path) {
                        if md.is_file() {
                            total = total.saturating_add(md.len());
                        } else if md.is_dir() {
                            total = total.saturating_add(dir_size(&path));
                        }
                    }
                }
            }
            total
        }
        if let Ok(entries) = std::fs::read_dir(dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_dir() { continue; }
                let manifest_path = path.join("manifest.json");
                if !manifest_path.exists() { continue; }
                let manifest_txt = match std::fs::read_to_string(&manifest_path) { Ok(t)=>t, Err(_)=>continue };
                let manifest: serde_json::Value = match serde_json::from_str(&manifest_txt) { Ok(j)=>j, Err(_)=>continue };
                let header = match manifest.get("header") { Some(h)=>h, None=>continue };
                let uuid = header.get("uuid").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let version_vec: Vec<i64> = header.get("version").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|n| n.as_i64()).collect()).unwrap_or_default();
                let version_string = version_vec.iter().map(|n| n.to_string()).collect::<Vec<_>>().join(".");
                let mut name = header.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let mut description = header.get("description").and_then(|v| v.as_str()).unwrap_or("").to_string();
                if (name.starts_with("pack.") || description.starts_with("pack.")) && path.join("texts").exists() {
                    let lang_path = path.join("texts").join("en_US.lang");
                    if lang_path.exists() {
                        let map = read_lang(&lang_path);
                        if name.starts_with("pack.") { if let Some(v) = map.get(&name) { name = v.clone(); } }
                        if description.starts_with("pack.") { if let Some(v) = map.get(&description) { description = v.clone(); } }
                    }
                }
                // determine if this pack is referenced in the world's ref file and capture selected subpack
                let mut selected_subpack = serde_json::Value::Null;
                let enabled = if let Some(entry) = refs.get(&uuid) {
                    // compare version arrays if present
                    let ref_ver = entry.get("version").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|n| n.as_i64()).collect::<Vec<i64>>() ).unwrap_or_default();
                    if !ref_ver.is_empty() {
                        if ref_ver == version_vec {
                            if let Some(sp) = entry.get("subpack") { selected_subpack = sp.clone(); }
                            true
                        } else { false }
                    } else {
                        // if no version info in ref, treat as enabled
                        if let Some(sp) = entry.get("subpack") { selected_subpack = sp.clone(); }
                        true
                    }
                } else { false };
                // Debug: print subpacks found in manifest (if any) and the selected_subpack read from world refs
                // (debug logs removed)
                let modules = manifest.get("modules").cloned().unwrap_or(serde_json::Value::Null);
                let dependencies = manifest.get("dependencies").cloned().unwrap_or(serde_json::Value::Null);
                let icon_path = path.join("pack_icon.png");
                let icon = if icon_path.exists() { Some(icon_path.to_string_lossy().to_string()) } else { None };
                let size = dir_size(&path);
                out.push(PackInfo { uuid, version: version_vec, version_string, name, description, enabled, path: path.to_string_lossy().to_string(), kind: kind.to_string(), modules, dependencies, icon, size_bytes: size, selected_subpack, raw: manifest.clone() });
            }
        }
        out
    }

    let behavior = scan(&behavior_dir, &behavior_refs, "behavior");
    let resource = scan(&resource_dir, &resource_refs, "resource");
    Ok(serde_json::json!({ "behavior": behavior, "resource": resource }))
}

#[tauri::command]
fn read_file_base64(path: &str) -> Result<serde_json::Value, String> {
    use std::fs;
    use std::path::Path;
    // bring the Engine trait into scope so we can call `encode` on the STANDARD engine
    use base64::Engine;
    let p = Path::new(path);
    if !p.exists() { return Err("file not found".into()); }
    if !p.is_file() { return Err("not a file".into()); }

    let data = match fs::read(p) { Ok(d)=>d, Err(e)=> return Err(e.to_string()) };
    // detect mime by magic bytes when possible to avoid relying on extension
    let mime = if data.len() >= 3 && data[0] == 0xFF && data[1] == 0xD8 {
        "image/jpeg"
    } else if data.len() >= 8 && data[0] == 0x89 && data[1] == b'P' && data[2] == b'N' && data[3] == b'G' {
        "image/png"
    } else if data.len() >= 4 && &data[0..4] == b"RIFF" && data.len() >= 12 && &data[8..12] == b"WEBP" {
        "image/webp"
    } else if data.len() >= 3 && &data[0..3] == b"GIF" {
        "image/gif"
    } else if data.len() >= 5 && (data.starts_with(b"<?xml") || data.windows(5).any(|w| w == b"<svg")) {
        "image/svg+xml"
    } else {
        // fallback to extension-based detection
        let ext = p.extension().and_then(|s| s.to_str()).unwrap_or("bin").to_lowercase();
        match ext.as_str() {
            "jpg" | "jpeg" => "image/jpeg",
            "webp" => "image/webp",
            "svg" => "image/svg+xml",
            "png" => "image/png",
            _ => "application/octet-stream",
        }
    };
    let b64 = base64::engine::general_purpose::STANDARD.encode(&data);
    Ok(serde_json::json!({"mime": mime, "base64": b64}))
}

// Expose simple world metadata: world name (levelname.txt) and optional world icon path
#[tauri::command]
fn read_world_metadata(path: &str) -> Result<serde_json::Value, String> {
    use std::path::PathBuf;
    use std::fs;

    let wp = PathBuf::from(path);
    if !wp.exists() { return Err("world path not found".into()); }
    if !wp.is_dir() { return Err("not a directory".into()); }

    let levelname = wp.join("levelname.txt");
    let has_levelname = levelname.exists() && levelname.is_file();
    let name = if has_levelname {
        fs::read_to_string(&levelname).unwrap_or_default().trim().to_string()
    } else {
        // fallback to folder name
        wp.file_name().and_then(|s| s.to_str()).unwrap_or("").to_string()
    };

    // look for common icon filenames
    let mut icon_path: Option<String> = None;
    let candidates = ["world_icon.png", "world_icon.jpg", "world_icon.jpeg", "world_icon.webp", "world_icon.bmp", "world_icon.gif"];
    for c in &candidates {
        let p = wp.join(c);
        if p.exists() && p.is_file() { icon_path = Some(p.to_string_lossy().to_string()); break; }
    }

    // detect bedrock-like world by presence of world pack references or levelname.txt
    let is_bedrock = has_levelname || wp.join("world_behavior_packs.json").exists() || wp.join("world_resource_packs.json").exists();

    Ok(serde_json::json!({
        "isBedrock": is_bedrock,
        "worldName": name,
        "hasLevelNameTxt": has_levelname,
        "iconPath": icon_path,
    }))
}

#[tauri::command]
fn save_level_name_txt(path: &str, name: &str) -> Result<serde_json::Value, String> {
    use std::path::PathBuf;
    use std::fs;

    let wp = PathBuf::from(path);
    if !wp.exists() || !wp.is_dir() { return Err("world path not found".into()); }
    let levelname = wp.join("levelname.txt");
    fs::write(&levelname, name).map_err(|e| e.to_string())?;
    Ok(serde_json::json!({ "saved": true, "path": levelname.to_string_lossy() }))
}

#[tauri::command]
fn save_world_icon(path: &str, base64_data: &str) -> Result<serde_json::Value, String> {
    use std::path::PathBuf;
    use std::fs;
    use base64::Engine;

    let wp = PathBuf::from(path);
    if !wp.exists() || !wp.is_dir() { return Err("world path not found".into()); }
    // Always write to world_icon.jpeg per spec (replace previous icon)
    let out_path = wp.join("world_icon.jpeg");
    let bytes = match base64::engine::general_purpose::STANDARD.decode(base64_data) { Ok(b)=>b, Err(e)=> return Err(e.to_string()) };
    fs::write(&out_path, &bytes).map_err(|e| e.to_string())?;
    Ok(serde_json::json!({ "saved": true, "path": out_path.to_string_lossy() }))
}

#[tauri::command]
fn world_toggle_pack(path: &str, kind: &str, uuid: &str, version: Vec<i64>, enable: bool, subpack: Option<String>) -> Result<(), String> {
    use std::{fs, path::PathBuf};
    let world = PathBuf::from(path);
    if !world.exists() { return Err("world path not found".into()); }
    let file = match kind { "behavior" => world.join("world_behavior_packs.json"), "resource" => world.join("world_resource_packs.json"), _ => return Err("invalid kind".into()) };
    let mut arr: serde_json::Value = if file.exists() { fs::read_to_string(&file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(serde_json::Value::Array(vec![])) } else { serde_json::Value::Array(vec![]) };
    let version_val = serde_json::Value::Array(version.iter().map(|n| serde_json::Value::from(*n)).collect());
    let mut changed = false;
    if let Some(list) = arr.as_array_mut() {
        if enable {
            // If an entry exists, update version and subpack; otherwise insert
            let mut found = false;
            for item in list.iter_mut() {
                if item.get("pack_id").and_then(|v| v.as_str()) == Some(uuid) {
                    item.as_object_mut().map(|m| { m.insert("version".to_string(), version_val.clone()); if let Some(sp) = &subpack { m.insert("subpack".to_string(), serde_json::Value::String(sp.clone())); } else { m.remove("subpack"); } });
                    found = true; changed = true; break;
                }
            }
            if !found {
                let mut new_entry = serde_json::json!({"pack_id": uuid, "version": version_val });
                if let Some(sp) = &subpack { if let Some(obj) = new_entry.as_object_mut() { obj.insert("subpack".to_string(), serde_json::Value::String(sp.clone())); } }
                list.push(new_entry);
                changed = true;
            }
        } else {
            let orig_len = list.len();
            list.retain(|item| item.get("pack_id").and_then(|v| v.as_str()) != Some(uuid));
            changed = list.len() != orig_len;
        }
    }
    if changed { fs::write(&file, serde_json::to_string_pretty(&arr).unwrap()).map_err(|e| e.to_string())?; }
    Ok(())
}

#[tauri::command]
fn update_manifest_dependencies(manifest_path: &str, updates: serde_json::Value) -> Result<serde_json::Value, String> {
    use std::fs;
    use std::path::Path;
    use regex::Regex;

    let p = Path::new(manifest_path);
    if !p.exists() { return Err("manifest not found".into()); }
    if !p.is_file() { return Err("manifest path is not a file".into()); }
    let txt = fs::read_to_string(p).map_err(|e| e.to_string())?;
    let updates_map = if updates.is_object() { updates.as_object().cloned().unwrap() } else { return Err("updates must be an object".into()); };

    // We'll look for occurrences like: { "module_name": "@minecraft/server", "version": "1.2.3" }
    // and replace only the version string. This keeps the rest of the file (ordering/spacing) intact.
    let mut new_txt = txt.clone();
    let mut changed = false;

    for (k, v) in updates_map.iter() {
        if !k.starts_with("@minecraft/") { continue; }
        let desired = match v.as_str() { Some(s)=>s.to_string(), None=>continue };
        // regex: find module_name field with this key, then find the version field following it (string or array)
        // This regex is intentionally permissive about whitespace and other fields ordering.
        let pattern = format!(r#"(?s)(\{{[^\}}]*?"module_name"\s*:\s*"{}"[^\}}]*?"version"\s*:\s*)("[^"]*"|\[[^\]]*\])"#, regex::escape(k));
        let re = Regex::new(&pattern).map_err(|e| e.to_string())?;
        // replace with the desired string value
        let replaced = re.replace_all(&new_txt, |caps: &regex::Captures| {
            let prefix = caps.get(1).map(|m| m.as_str()).unwrap_or("");
            // keep as a JSON string
            format!("{}\"{}\"", prefix, desired)
        });
        if replaced != new_txt {
            new_txt = replaced.into_owned();
            changed = true;
        }
    }

    if changed {
        fs::write(p, new_txt).map_err(|e| e.to_string())?;
    }
    Ok(serde_json::json!({ "changed": changed }))
}

#[tauri::command]
fn install_pack_file(file_path: &str, world_path: &str) -> Result<serde_json::Value, String> {
    use std::path::Path;
    use std::fs;
    use std::io::Cursor;
    use zip::ZipArchive;

    // helper to move directory; on cross-device rename failure, fall back to recursive copy + remove
    fn move_dir(src: &std::path::Path, dst: &std::path::Path) -> Result<(), String> {
        use std::fs;
        use std::io;

        // try atomic rename first
        if fs::rename(src, dst).is_ok() { return Ok(()); }

        // if rename failed, attempt to copy recursively then remove source
        // implement a simple recursive copy
        fn copy_recursive(from: &std::path::Path, to: &std::path::Path) -> io::Result<()> {
            if !to.exists() { fs::create_dir_all(to)?; }
            for entry in fs::read_dir(from)? {
                let entry = entry?;
                let p = entry.path();
                let destp = to.join(entry.file_name());
                if p.is_dir() {
                    copy_recursive(&p, &destp)?;
                } else if p.is_file() {
                    // ensure parent exists
                    if let Some(parent) = destp.parent() { fs::create_dir_all(parent)?; }
                    fs::copy(&p, &destp)?;
                }
            }
            Ok(())
        }

        copy_recursive(src, dst).map_err(|e| e.to_string())?;
        fs::remove_dir_all(src).map_err(|e| e.to_string())?;
        Ok(())
    }

    let fp = Path::new(file_path);
    if !fp.exists() { return Err("file not found".into()); }

    let wp = Path::new(world_path);
    if !wp.exists() { return Err("world path not found".into()); }

    let ext = fp.extension().and_then(|s| s.to_str()).unwrap_or("").to_lowercase();

    // helper: inspect a folder for manifest.json and return its parsed JSON and path
    fn inspect_manifest_in_dir(dir: &std::path::Path) -> Option<(serde_json::Value, String)> {
        let m = dir.join("manifest.json");
        if m.exists() && m.is_file() {
            if let Ok(txt) = std::fs::read_to_string(&m) {
                if let Ok(json) = serde_json::from_str::<serde_json::Value>(&txt) {
                    return Some((json, dir.to_string_lossy().to_string()));
                }
            }
        }
        None
    }

    // create a temp dir to extract
    let tmpdir = std::env::temp_dir().join(format!("addonmgr_unpack_{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&tmpdir).map_err(|e| e.to_string())?;

    if ext == "mcpack" || ext == "zip" {
        // treat as single addon archive
        let data = fs::read(fp).map_err(|e| e.to_string())?;
        let mut archive = ZipArchive::new(Cursor::new(data)).map_err(|e| e.to_string())?;
        for i in 0..archive.len() {
            let mut f = archive.by_index(i).map_err(|e| e.to_string())?;
            let outpath = tmpdir.join(f.mangled_name());
            if f.is_dir() {
                fs::create_dir_all(&outpath).map_err(|e| e.to_string())?;
            } else {
                if let Some(parent) = outpath.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
                let mut outfile = fs::File::create(&outpath).map_err(|e| e.to_string())?;
                std::io::copy(&mut f, &mut outfile).map_err(|e| e.to_string())?;
            }
        }

        // after extraction, find manifest at tmpdir or its single child
        let mut found = None;
        if let Some((j,p)) = inspect_manifest_in_dir(&tmpdir) { found = Some((j,p)); }
        if found.is_none() {
            // check first-level subdirs
            if let Ok(entries) = fs::read_dir(&tmpdir) {
                for e in entries.flatten() {
                    let path = e.path();
                    if path.is_dir() {
                        if let Some((j,p)) = inspect_manifest_in_dir(&path) { found = Some((j,p)); break; }
                    }
                }
            }
        }
        if found.is_none() { return Err("manifest not found in archive".into()); }
        let (manifest, src_dir) = found.unwrap();
        // determine type by modules
        let mut kind = "resource";
        if let Some(mods) = manifest.get("modules") {
            if let Some(arr) = mods.as_array() {
                for m in arr {
                    if m.get("type").and_then(|v| v.as_str()) == Some("script") { kind = "behavior"; break; }
                    if m.get("type").and_then(|v| v.as_str()) == Some("resources") { kind = "resource"; }
                }
            }
        }
        // determine destination
        let dest = if kind == "behavior" { wp.join("behavior_packs") } else { wp.join("resource_packs") };
        fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
        // helper to move directory; on cross-device rename failure, fall back to recursive copy + remove
        fn move_dir(src: &std::path::Path, dst: &std::path::Path) -> Result<(), String> {
            use std::fs;
            use std::io;

            // try atomic rename first
            if fs::rename(src, dst).is_ok() { return Ok(()); }

            // if rename failed, attempt to copy recursively then remove source
            // implement a simple recursive copy
            fn copy_recursive(from: &std::path::Path, to: &std::path::Path) -> io::Result<()> {
                if !to.exists() { fs::create_dir_all(to)?; }
                for entry in fs::read_dir(from)? {
                    let entry = entry?;
                    let p = entry.path();
                    let destp = to.join(entry.file_name());
                    if p.is_dir() {
                        copy_recursive(&p, &destp)?;
                    } else if p.is_file() {
                        // ensure parent exists
                        if let Some(parent) = destp.parent() { fs::create_dir_all(parent)?; }
                        fs::copy(&p, &destp)?;
                    }
                }
                Ok(())
            }

            copy_recursive(src, dst).map_err(|e| e.to_string())?;
            fs::remove_dir_all(src).map_err(|e| e.to_string())?;
            Ok(())
        }

        // move extracted folder into dest with folder name from src_dir
        let src_path = std::path::PathBuf::from(src_dir);
        let folder_name = src_path.file_name().and_then(|s| s.to_str()).unwrap_or("addon");
        let final_dest = dest.join(folder_name);
        // if final_dest exists, generate unique suffix
        let mut uniq = final_dest.clone();
        let mut i = 1;
        while uniq.exists() { uniq = dest.join(format!("{}-{}", folder_name, i)); i+=1; }
        move_dir(&src_path, &uniq)?;
        return Ok(serde_json::json!({ "installed": true, "path": uniq.to_string_lossy().to_string(), "kind": kind }));
    }

    if ext == "mcaddon" {
        // mcaddon commonly contains multiple mcpack-like folders. Extract and inspect each top-level folder
        let data = fs::read(fp).map_err(|e| e.to_string())?;
        let mut archive = ZipArchive::new(Cursor::new(data)).map_err(|e| e.to_string())?;
        for i in 0..archive.len() {
            let mut f = archive.by_index(i).map_err(|e| e.to_string())?;
            let outpath = tmpdir.join(f.mangled_name());
            if f.is_dir() {
                fs::create_dir_all(&outpath).map_err(|e| e.to_string())?;
            } else {
                if let Some(parent) = outpath.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
                let mut outfile = fs::File::create(&outpath).map_err(|e| e.to_string())?;
                std::io::copy(&mut f, &mut outfile).map_err(|e| e.to_string())?;
            }
        }
        let mut installed = Vec::new();
        if let Ok(entries) = fs::read_dir(&tmpdir) {
            for e in entries.flatten() {
                let path = e.path();
                if path.is_dir() {
                    if let Some((manifest, _p)) = inspect_manifest_in_dir(&path) {
                        // determine kind
                        let mut kind = "resource";
                        if let Some(mods) = manifest.get("modules") {
                            if let Some(arr) = mods.as_array() {
                                for m in arr {
                                    if m.get("type").and_then(|v| v.as_str()) == Some("script") { kind = "behavior"; break; }
                                }
                            }
                        }
                        let dest = if kind == "behavior" { wp.join("behavior_packs") } else { wp.join("resource_packs") };
                        fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
                        let folder_name = path.file_name().and_then(|s| s.to_str()).unwrap_or("addon");
                        let mut uniq = dest.join(folder_name);
                        let mut i = 1;
                        while uniq.exists() { uniq = dest.join(format!("{}-{}", folder_name, i)); i+=1; }
                        // try move with fallback copy+remove for cross-device moves
                        move_dir(&path, &uniq)?;
                        installed.push(serde_json::json!({ "path": uniq.to_string_lossy().to_string(), "kind": kind }));
                    }
                }
            }
        }
        return Ok(serde_json::json!({ "installed": installed }));
    }

    Err("unsupported file extension".into())
}

#[tauri::command]
fn uninstall_pack(world_path: &str, pack_path: &str) -> Result<serde_json::Value, String> {
    use std::path::PathBuf;
    use std::fs;

    let wp = PathBuf::from(world_path);
    if !wp.exists() || !wp.is_dir() { return Err("world path not found".into()); }

    let p = PathBuf::from(pack_path);
    if !p.exists() { return Err("pack path not found".into()); }

    // ensure pack_path is inside either behavior_packs or resource_packs of the given world
    let behavior_dir = wp.join("behavior_packs");
    let resource_dir = wp.join("resource_packs");

    // canonicalize to compare safely
    let canon_p = match fs::canonicalize(&p) { Ok(c)=>c, Err(_)=> return Err("failed to canonicalize pack path".into()) };
    let canon_behavior = fs::canonicalize(&behavior_dir).ok();
    let canon_resource = fs::canonicalize(&resource_dir).ok();

    let mut kind_opt: Option<&str> = None;
    if let Some(cb) = &canon_behavior { if canon_p.starts_with(cb) { kind_opt = Some("behavior"); } }
    if kind_opt.is_none() { if let Some(cr) = &canon_resource { if canon_p.starts_with(cr) { kind_opt = Some("resource"); } } }
    if kind_opt.is_none() { return Err("pack path is not inside world packs folder".into()); }
    let kind = kind_opt.unwrap();

    // try to read manifest.json to obtain pack_id (uuid) and version, so we can remove references
    let manifest = p.join("manifest.json");
    let mut removed_ref = false;
    if manifest.exists() {
        if let Ok(txt) = fs::read_to_string(&manifest) {
            if let Ok(j) = serde_json::from_str::<serde_json::Value>(&txt) {
                if let Some(header) = j.get("header") {
                    if let Some(uuid) = header.get("uuid").and_then(|v| v.as_str()) {
                        // remove from world_behavior_packs.json or world_resource_packs.json
                        let ref_file = if kind=="behavior" { wp.join("world_behavior_packs.json") } else { wp.join("world_resource_packs.json") };
                        if ref_file.exists() {
                            if let Ok(orig) = fs::read_to_string(&ref_file) {
                                if let Ok(mut arr) = serde_json::from_str::<serde_json::Value>(&orig) {
                                    if let Some(list) = arr.as_array_mut() {
                                        let orig_len = list.len();
                                        list.retain(|item| item.get("pack_id").and_then(|v| v.as_str()) != Some(uuid));
                                        if list.len() != orig_len {
                                            if let Ok(s) = serde_json::to_string_pretty(&arr) { let _ = fs::write(&ref_file, s); }
                                            removed_ref = true;
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // remove the directory
    fs::remove_dir_all(&p).map_err(|e| e.to_string())?;

    Ok(serde_json::json!({ "removed": true, "removed_reference": removed_ref, "path": p.to_string_lossy().to_string(), "kind": kind }))
}

#[tauri::command]
fn save_pack_priority(world_path: &str, kind: &str, order: Vec<String>) -> Result<serde_json::Value, String> {
    use std::fs;
    use std::path::PathBuf;

    let wp = PathBuf::from(world_path);
    if !wp.exists() || !wp.is_dir() { return Err("world path not found".into()); }

    let ref_file = if kind == "behavior" { wp.join("world_behavior_packs.json") } else { wp.join("world_resource_packs.json") };
    if !ref_file.exists() { return Err("reference file not found".into()); }

    let orig = fs::read_to_string(&ref_file).map_err(|e| e.to_string())?;
    let mut arr: serde_json::Value = serde_json::from_str(&orig).map_err(|e| e.to_string())?;
    let list = arr.as_array_mut().ok_or_else(|| "unexpected json structure".to_string())?;

    // create a map by pack_id to entry
    let mut map: std::collections::HashMap<String, serde_json::Value> = std::collections::HashMap::new();
    for item in list.iter() {
        if let Some(id) = item.get("pack_id").and_then(|v| v.as_str()) {
            map.insert(id.to_string(), item.clone());
        }
    }

    // build new list based on provided order array; any ids not found are ignored; append remaining ones at end
    let mut new_list: Vec<serde_json::Value> = Vec::new();
    for id in order.iter() {
        if let Some(it) = map.remove(id) { new_list.push(it); }
    }
    // append remaining
    for (_, v) in map.into_iter() { new_list.push(v); }

    let out = serde_json::to_string_pretty(&serde_json::Value::Array(new_list)).map_err(|e| e.to_string())?;
    fs::write(&ref_file, out).map_err(|e| e.to_string())?;
    Ok(serde_json::json!({ "saved": true }))
}

#[tauri::command]
fn read_pack_priority(world_path: &str, kind: &str) -> Result<serde_json::Value, String> {
    use std::path::PathBuf;
    use std::fs;
    let wp = PathBuf::from(world_path);
    if !wp.exists() { return Err("world path not found".into()); }
    let ref_file = if kind == "behavior" { wp.join("world_behavior_packs.json") } else { wp.join("world_resource_packs.json") };
    if !ref_file.exists() { return Ok(serde_json::Value::Array(vec![])); }
    let txt = match fs::read_to_string(&ref_file) { Ok(t)=>t, Err(e)=> return Err(e.to_string()) };
    let v: serde_json::Value = match serde_json::from_str(&txt) { Ok(j)=>j, Err(e)=> return Err(e.to_string()) };
    if let Some(arr) = v.as_array() {
        // extract pack_id field in order
        let mut out = vec![];
        for item in arr {
            if let Some(id) = item.get("pack_id").and_then(|s| s.as_str()) {
                out.push(serde_json::Value::String(id.to_string()));
            }
        }
        return Ok(serde_json::Value::Array(out));
    }
    Ok(serde_json::Value::Array(vec![]))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
    .invoke_handler(tauri::generate_handler![greet, world_validate, world_list_packs, read_file_base64, world_toggle_pack, update_manifest_dependencies, install_pack_file, uninstall_pack, save_pack_priority, read_pack_priority, read_world_metadata, save_level_name_txt, save_world_icon])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
