//! The field descriptions are data shared with the viewer's form. Each
//! request reads current files and overlays the preset, then the request.
use super::*;
use std::sync::LazyLock;
pub static SCHEMA: LazyLock<Value> =
    LazyLock::new(|| serde_json::from_str(include_str!("../panel_schema.json")).unwrap());
pub fn shipped() -> Result<Value> {
    let mut m = json!({});
    for k in ["bake", "terrain", "fetch"] {
        let path = PathBuf::from(format!("{k}.toml"));
        m[k] = if k == "fetch" && !path.is_file() {
            json!({})
        } else {
            read_toml(&path)?
        }
    }
    Ok(m)
}
fn lookup<'a>(root: &'a Value, path: &str) -> &'a Value {
    path.split('.').fold(root, |v, k| &v[k])
}
pub fn describe() -> Result<Value> {
    let m = shipped()?;
    let mut out = SCHEMA.clone();
    for group in out["files"].as_object_mut().unwrap().values_mut() {
        for field in group.as_array_mut().unwrap() {
            let v = lookup(&m, string(&field["path"])?);
            field["given"] = json!(!v.is_null());
            if !v.is_null() {
                field["value"] = v.clone()
            }
        }
    }
    Ok(out)
}
fn check_field(info: &Value, v: &Value, item: bool) -> bool {
    if v.is_null() && info["may_be_none"] == true {
        return true;
    }
    let choices = |v: &Value| info["choices"].as_array().is_some_and(|a| a.contains(v));
    let kind = if item {
        "number"
    } else {
        info["kind"].as_str().unwrap_or("")
    };
    let good = match kind {
        "whole" => v.is_i64() || v.is_u64(),
        "number" => v.is_number(),
        "bool" => v.is_boolean(),
        "text" => v.is_string(),
        "choice" => choices(v),
        "names" => v.as_array().is_some_and(|a| a.iter().all(choices)),
        "numbers" => v.as_array().is_some_and(|a| a.iter().all(Value::is_number)),
        "number_table" => v
            .as_object()
            .is_some_and(|m| m.values().all(Value::is_number)),
        "providers" => v.as_array().is_some_and(|a| a.iter().all(Value::is_object)),
        _ => false,
    };
    good && v.as_f64().is_none_or(|n| {
        info["minimum"]
            .as_f64()
            .is_none_or(|x| n > x || n == x && info["minimum_open"] != true)
            && info["maximum"].as_f64().is_none_or(|x| n <= x)
    })
}
fn field(path: &str) -> Result<(&'static Value, bool)> {
    for f in SCHEMA["files"]
        .as_object()
        .unwrap()
        .values()
        .flat_map(|g| g.as_array().unwrap())
    {
        let name = f["path"].as_str().unwrap();
        if path == name {
            return Ok((f, false));
        }
        if f["kind"] == "number_table"
            && path
                .strip_prefix(name)
                .is_some_and(|k| k.starts_with('.') && k.len() > 1 && !k[1..].contains('.'))
        {
            return Ok((f, true));
        }
    }
    let setting = path.to_owned();
    bail!(refusal(
        Cause::SettingUnknown { setting },
        format!("unknown setting {path}")
    ))
}
fn set(root: &mut Value, path: &str, value: Option<&Value>) -> Result<()> {
    let (parent, key) = path.rsplit_once('.').context("invalid setting")?;
    let mut node = root;
    for k in parent.split('.') {
        if node[k].is_null() {
            node[k] = json!({})
        }
        node = &mut node[k]
    }
    let map = node.as_object_mut().context("expected section")?;
    if let Some(v) = value {
        map.insert(key.into(), v.clone());
    } else {
        map.remove(key);
    }
    Ok(())
}
fn apply(m: &mut Value, options: &mut Value, v: &Value) -> Result<()> {
    if !v["changes"].is_null() {
        for (path, value) in v["changes"]
            .as_object()
            .with_context(|| odd("expected changes object"))?
        {
            let (f, item) = field(path)?;
            ensure!(
                check_field(f, value, item),
                bad_setting(path, format!("invalid value for {path}"))
            );
            let written = if item || f["kind"] == "number" {
                json!(num(value)?)
            } else {
                value.clone()
            };
            set(m, path, Some(&written))?;
        }
    }
    if !v["unset"].is_null() {
        for path in v["unset"]
            .as_array()
            .with_context(|| odd("expected unset array"))?
        {
            let path = string(path)?;
            let (f, _) = field(path)?;
            let setting = path.to_owned();
            ensure!(
                f["may_be_left_out"] == true && v["changes"].get(path).is_none(),
                refusal(
                    Cause::SettingUnset { setting },
                    format!("cannot unset {path}")
                )
            );
            set(m, path, None)?
        }
    }
    if !v["options"].is_null() {
        for (step, fields) in v["options"].as_object().with_context(|| odd("options"))? {
            ensure!(
                STEPS.contains(&step.as_str()) || alone(step).is_some(),
                odd(format!("unknown step {step}"))
            );
            for (k, val) in fields
                .as_object()
                .with_context(|| odd("expected options table"))?
            {
                let bad = |said: String| {
                    let option = format!("{step}.{k}");
                    refusal(Cause::OptionValue { option }, said)
                };
                if alone(step).is_some() {
                    ensure!(
                        k == "force" && val.is_boolean(),
                        odd(format!("invalid option {step}.{k}"))
                    )
                } else {
                    let f = SCHEMA["options"][step]
                        .as_array()
                        .unwrap()
                        .iter()
                        .find(|f| f["name"] == *k)
                        .with_context(|| odd(format!("unknown option {step}.{k}")))?;
                    ensure!(
                        check_field(f, val, false),
                        bad(format!("invalid option {step}.{k}"))
                    );
                    if k == "workers" && !val.is_null() {
                        ensure!(
                            num(val)? <= 64.,
                            bad("workers must be at most 64".to_owned())
                        )
                    }
                    if k == "layers" && !val.is_null() {
                        ensure!(
                            val.as_array().is_some_and(|a| !a.is_empty()),
                            refusal(Cause::LayersEmpty {}, "empty layers")
                        )
                    }
                }
                options[step][k] = val.clone()
            }
        }
    }
    Ok(())
}
/// What a request asks for: the settings files of its run, as they are written, the options of
/// its steps, and the bake and terrain settings the files give.
pub struct Resolved {
    pub files: Value,
    pub options: Value,
    pub bake: settings::Bake,
    pub terrain: settings::Terrain,
}
pub fn resolve(data: &Path, body: &Value, terrain: bool) -> Result<Resolved> {
    let mut files = shipped()?;
    let mut options = json!({});
    if let Some(name) = body["preset"].as_str().filter(|v| !v.is_empty()) {
        apply(&mut files, &mut options, &preset(data, name)?)?
    }
    apply(&mut files, &mut options, body)?;
    let s = settings::bake(files["bake"].clone())?;
    let t = settings::terrain(files["terrain"].clone())?;
    settings::fetch(files["fetch"].clone())?;
    if terrain {
        let (edge, cell) = (s.tiles.size_m, t.grid.cell_m.get());
        ensure!(
            ((edge / cell).round() * cell - edge).abs() < 1e-8,
            refusal(
                Cause::TerrainEdge { cell, edge },
                "terrain.grid.cell_m must divide bake.tiles.size_m"
            )
            .on(&["terrain.grid.cell_m", "bake.tiles.size_m"])
        );
    }
    Ok(Resolved {
        files,
        options,
        bake: s,
        terrain: t,
    })
}
pub fn option_args(options: &Value, step: &str) -> Vec<String> {
    let mut a = vec![];
    if alone(step).is_some() {
        if options[step]["force"] == true {
            a.push("--force".into())
        }
        return a;
    }
    for f in SCHEMA["options"][step].as_array().unwrap() {
        let v = &options[step][f["name"].as_str().unwrap()];
        if v.is_null() || v == &f["default"] {
            continue;
        }
        a.push(f["flag"].as_str().unwrap().to_owned());
        if !v.is_boolean() {
            a.push(match v {
                Value::Array(items) => items
                    .iter()
                    .filter_map(Value::as_str)
                    .collect::<Vec<_>>()
                    .join(","),
                Value::String(s) => s.clone(),
                _ => v.to_string(),
            })
        }
    }
    a
}
pub fn preset_path(data: &Path, key: &str) -> Result<PathBuf> {
    valid(key)?;
    under(data, &data.join("presets").join(format!("{key}.toml")))
}
fn flatten(out: &mut Value, node: &Value, prefix: &str) -> Result<()> {
    for (k, v) in node
        .as_object()
        .with_context(|| bad_setting(prefix, "invalid preset"))?
    {
        let path = format!("{prefix}.{k}");
        if v.is_object() && field(&path).map_or(true, |(f, _)| f["kind"] == "number_table") {
            flatten(out, v, &path)?
        } else {
            field(&path)?;
            out[&path] = v.clone()
        }
    }
    Ok(())
}
pub fn no_preset(key: &str) -> Refusal {
    let preset = key.to_owned();
    refusal(Cause::PresetMissing { preset }, format!("no preset {key}")).at(404)
}
pub fn preset(data: &Path, key: &str) -> Result<Value> {
    let p = preset_path(data, key)?;
    ensure!(p.is_file(), no_preset(key));
    let doc = read_toml(&p)?;
    let mut out = json!({"name":key,"changes":{},"options":{},"unset":[]});
    for (k, v) in doc.as_object().context("preset")? {
        if matches!(k.as_str(), "options" | "unset") {
            out[k] = v.clone()
        } else {
            flatten(&mut out["changes"], v, k)?
        }
    }
    Ok(out)
}
pub fn put_preset(data: &Path, key: &str, body: &Value) -> Result<Value> {
    let path = preset_path(data, key)?;
    only(body, &["name", "changes", "unset", "options"])?;
    resolve(data, body, false)?;
    let mut v = json!({});
    for k in ["unset", "options"] {
        if !body[k].is_null() {
            v[k] = body[k].clone()
        }
    }
    // none is the default of every option that takes it, and TOML has no value for it
    if let Some(steps) = v["options"].as_object_mut() {
        for options in steps.values_mut().filter_map(Value::as_object_mut) {
            options.retain(|_, x| !x.is_null());
        }
    }
    if let Some(a) = body["changes"].as_object() {
        for (k, x) in a {
            set(&mut v, k, Some(x))?
        }
    }
    atomic(&path, toml::to_string(&v)?.as_bytes())?;
    preset(data, key)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The path and help text of every bake setting of a description, in its order.
    fn bake_texts(description: &Value) -> Vec<(String, String)> {
        description["files"]["bake"]
            .as_array()
            .unwrap()
            .iter()
            .map(|f| {
                let text = |k: &str| f[k].as_str().unwrap().to_owned();
                (text("path"), text("help"))
            })
            .collect()
    }

    #[test]
    fn bake_settings_described_as_the_viewer_fixture_holds_them() -> Result<()> {
        let fixture: Value =
            serde_json::from_str(include_str!("../../testdata/viewer/settings.json"))?;
        assert_eq!(bake_texts(&describe()?), bake_texts(&fixture));
        Ok(())
    }

    #[test]
    fn fetch_settings_described_and_judged_as_the_fetch_does() -> Result<()> {
        let numbers = |v: &Value| match v {
            Value::Array(a) => json!(a.iter().map(Value::as_f64).collect::<Vec<_>>()),
            v => v.as_f64().map_or(v.clone(), |n| json!(n)),
        };
        let own = json!({"fetch": settings::fetch(json!({}))?});
        let described = SCHEMA["files"]["fetch"].as_array().unwrap();
        for f in described {
            let path = string(&f["path"])?;
            let v = lookup(&own, path);
            assert_eq!(numbers(v), numbers(&f["when_left_out"]), "{path}");
        }
        let sections = own["fetch"].as_object().unwrap().values();
        let keys: usize = sections.map(|s| s.as_object().unwrap().len()).sum();
        assert_eq!(described.len(), keys);
        // within the field's own bounds, but below the first try's memory
        let body = json!({"changes": {"fetch.download.sort_memory_retry_mb": 200}});
        let e = resolve(Path::new("data"), &body, false).err().unwrap();
        assert!(e.to_string().starts_with("download.sort_memory_retry_mb"));
        Ok(())
    }

    #[test]
    fn workers_described_as_the_bake_takes_them() -> Result<()> {
        let mut own = shipped()?["bake"].clone();
        own.as_object_mut().unwrap().remove("run");
        let own = settings::bake(own)?.run.workers;
        let (f, _) = field("bake.run.workers")?;
        assert_eq!(f["when_left_out"], own);
        assert_eq!(own, 8);
        assert_eq!(
            (&f["may_be_left_out"], &f["in_header"]),
            (&json!(true), &json!(false))
        );
        let ask = |workers: Value| {
            let body = json!({"changes": {"bake.run.workers": workers}});
            resolve(Path::new("data"), &body, false)
        };
        assert_eq!(ask(json!(64))?.bake.run.workers, 64);
        for bad in [json!(0), json!(65), json!(1.5), Value::Null] {
            assert!(ask(bad.clone()).is_err(), "{bad}");
        }
        let body = json!({"unset": ["bake.run.workers"]});
        let config = resolve(Path::new("data"), &body, false)?;
        assert!(config.files["bake"]["run"]["workers"].is_null());
        Ok(())
    }

    #[test]
    fn workers_go_to_the_bake_only_when_given() -> Result<()> {
        let args = |options: Value| -> Result<Vec<String>> {
            let asked = resolve(Path::new("data"), &json!({"options": options}), false)?;
            Ok(option_args(&asked.options, "bake"))
        };
        assert_eq!(args(json!({}))?, [""; 0]);
        assert_eq!(args(json!({"bake": {"workers": null}}))?, [""; 0]);
        for n in [1, 8, 64] {
            let flag = ["--workers".to_owned(), n.to_string()];
            assert_eq!(args(json!({"bake": {"workers": n}}))?, flag);
        }
        for bad in [json!(0), json!(65), json!(1.5)] {
            assert!(args(json!({"bake": {"workers": bad}})).is_err(), "{bad}");
        }
        Ok(())
    }

    #[test]
    fn run_request_sets_an_extras_key_both_bakers_bake() -> Result<()> {
        let body = json!({"changes": {"bake.extras.street_names": true}});
        assert!(
            resolve(Path::new("data"), &body, false)?
                .bake
                .extras
                .street_names
        );
        Ok(())
    }
}
