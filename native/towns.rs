//! The towns of the world on this computer: their list as GeoNames makes it, checked and read, and the
//! search of a town by any of its names.
use super::*;
use std::io::Read;

/// The most towns an answer holds.
const MOST: usize = 8;
/// The most bytes a list unpacks to; the source's has 42 million.
const UNPACKED: u64 = 1 << 30;
/// Kinds of places nobody lives in any more: abandoned, historical, destroyed, a former capital.
const GONE: [&str; 4] = ["PPLQ", "PPLH", "PPLW", "PPLCH"];

/// The text of the one file a ZIP archive holds, with the size and the CRC-32 the archive states.
pub fn unpack(zip: &[u8]) -> Result<String> {
    let part = |at: usize, n: usize| {
        at.checked_add(n)
            .and_then(|end| zip.get(at..end))
            .context("the archive is cut off")
    };
    let two = |at| part(at, 2).map(|b| usize::from(u16::from_le_bytes([b[0], b[1]])));
    let four = |at| part(at, 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]));
    // the end record stands last, before a comment of at most 65 535 bytes
    let last = zip.len().checked_sub(22).context("not a ZIP archive")?;
    let end = (last.saturating_sub(65_535)..=last)
        .rev()
        .find(|&at| zip[at..].starts_with(b"PK\x05\x06"))
        .context("not a ZIP archive")?;
    ensure!(two(end + 10)? == 1, "the archive must hold one file");
    let entry = four(end + 16)? as usize;
    ensure!(part(entry, 4)? == b"PK\x01\x02", "damaged archive");
    ensure!(
        two(entry + 8)? & 1 == 0 && two(entry + 10)? == 8,
        "the file in the archive must be deflated and not encrypted"
    );
    let (crc, packed) = (four(entry + 16)?, four(entry + 20)? as usize);
    let size = u64::from(four(entry + 24)?);
    ensure!(size <= UNPACKED, "the file in the archive is too large");
    let file = four(entry + 42)? as usize;
    ensure!(part(file, 4)? == b"PK\x03\x04", "damaged archive");
    let body = part(file + 30 + two(file + 26)? + two(file + 28)?, packed)?;
    let mut text = Vec::with_capacity(size as usize);
    flate2::read::DeflateDecoder::new(body)
        .take(size + 1)
        .read_to_end(&mut text)
        .context("damaged archive")?;
    ensure!(
        text.len() as u64 == size && crc32fast::hash(&text) == crc,
        "the file in the archive does not have the size and CRC-32 stated"
    );
    String::from_utf8(text).context("expected UTF-8")
}

/// One row of the towns: https://download.geonames.org/export/dump/readme.txt
struct Row<'a> {
    name: &'a str,
    /// the name in plain letters, then the others, separated by commas
    ascii: &'a str,
    others: &'a str,
    lat: f64,
    lon: f64,
    kind: &'a str,
    country: &'a str,
    region: &'a str,
    people: u64,
}
fn row(line: &str) -> Result<Row<'_>> {
    let v = line.split('\t').collect::<Vec<_>>();
    ensure!(v.len() == 19, "expected 19 columns, found {}", v.len());
    let degrees = |k: usize, most: f64| {
        v[k].parse()
            .ok()
            .filter(|x: &f64| x.abs() <= most)
            .with_context(|| format!("invalid coordinate {}", v[k]))
    };
    ensure!(!v[1].trim().is_empty(), "a town without a name");
    ensure!(
        v[8].len() == 2 && v[8].bytes().all(|c| c.is_ascii_uppercase()),
        "invalid country {}",
        v[8]
    );
    Ok(Row {
        name: v[1],
        ascii: v[2],
        others: v[3],
        lat: degrees(4, 90.)?,
        lon: degrees(5, 180.)?,
        kind: v[7],
        country: v[8],
        region: v[10],
        people: v[14].parse().context("invalid number of people")?,
    })
}
fn rows<'a, T>(
    text: &'a str,
    read: impl Fn(&'a str) -> Result<T>,
    mut each: impl FnMut(T),
) -> Result<usize> {
    let mut count = 0;
    for line in text.lines() {
        count += 1;
        each(read(line).with_context(|| format!("row {count}"))?);
    }
    ensure!(count > 0, "no rows");
    Ok(count)
}
/// The code of a region (`US.MA`) and its name.
fn region(line: &str) -> Result<(&str, &str)> {
    let v = line.split('\t').collect::<Vec<_>>();
    ensure!(
        v.len() == 4 && v[0].contains('.') && !v[1].trim().is_empty(),
        "expected the code and the name of a region"
    );
    Ok((v[0], v[1]))
}
/// How many rows the archive of the towns has, each of them checked.
pub fn check_towns(zip: &[u8]) -> Result<usize> {
    rows(&unpack(zip)?, row, |_| ())
}
/// How many rows the file of the regions has, each of them checked.
pub fn check_regions(bytes: &[u8]) -> Result<usize> {
    rows(std::str::from_utf8(bytes)?, region, |_| ())
}

/// Letters with a mark, small ones, after the letters they are without it. Marks that stand alone are left
/// out by `fold`; letters without a line here stay as they are.
const PLAIN: [(&str, &str); 62] = [
    ("a", "àáâãäåāăąǎǟǡǻȁȃȧḁạảấầẩẫậắằẳẵặ"),
    ("b", "ḃḅḇ"),
    ("c", "çćĉċčḉ"),
    ("d", "ďḋḍḏḑḓđð"),
    ("e", "èéêëēĕėęěȅȇȩḕḗḙḛḝẹẻẽếềểễệəǝɛ"),
    ("f", "ḟ"),
    ("g", "ĝğġģǧǵḡ"),
    ("h", "ĥȟḣḥḧḩḫẖħ"),
    ("i", "ìíîïĩīĭįǐȉȋḭḯỉịı"),
    ("j", "ĵǰ"),
    ("k", "ķǩḱḳḵ"),
    ("l", "ĺļľḷḹḻḽł"),
    ("m", "ḿṁṃ"),
    ("n", "ñńņňǹṅṇṉṋŋ"),
    ("o", "òóôõöōŏőơǒǫǭȍȏȫȭȯȱṍṏṑṓọỏốồổỗộớờởỡợøǿɔ"),
    ("p", "ṕṗ"),
    ("r", "ŕŗřȑȓṙṛṝṟ"),
    ("s", "śŝşšșṡṣṥṧṩ"),
    ("t", "ţťțṫṭṯṱẗ"),
    ("u", "ùúûüũūŭůűųưǔǖǘǚǜȕȗṳṵṷṹṻụủứừửữự"),
    ("v", "ṽṿ"),
    ("w", "ŵẁẃẅẇẉẘ"),
    ("x", "ẋẍ"),
    ("y", "ýÿŷȳẏẙỳỵỷỹ"),
    ("z", "źżžẑẓẕƶ"),
    ("ae", "æǣǽ"),
    ("oe", "œ"),
    ("ss", "ß"),
    ("th", "þ"),
    ("α", "άἀἁἂἃἄἅἆἇὰᾀᾁᾂᾃᾄᾅᾆᾇᾰᾱᾲᾳᾴᾶᾷ"),
    ("ε", "έἐἑἒἓἔἕὲ"),
    ("η", "ήἠἡἢἣἤἥἦἧὴᾐᾑᾒᾓᾔᾕᾖᾗῂῃῄῆῇ"),
    ("ι", "ΐίϊἰἱἲἳἴἵἶἷὶιῐῑῒῖῗ"),
    ("ο", "όὀὁὂὃὄὅὸ"),
    ("ρ", "ῤῥ"),
    ("σ", "ς"),
    ("υ", "ΰϋύὐὑὒὓὔὕὖὗὺῠῡῢῦῧ"),
    ("ω", "ώὠὡὢὣὤὥὦὧὼᾠᾡᾢᾣᾤᾥᾦᾧῲῳῴῶῷ"),
    ("а", "ӑӓ"),
    ("г", "ѓґ"),
    ("е", "ѐёӗ"),
    ("ж", "ӂӝ"),
    ("з", "ӟ"),
    ("и", "йѝӣӥ"),
    ("к", "ќ"),
    ("о", "ӧ"),
    ("у", "ўӯӱӳ"),
    ("ч", "ӵ"),
    ("ы", "ӹ"),
    ("э", "ӭ"),
    ("і", "ї"),
    // the last consonants of Korean syllables that are two letters
    ("ㄱㅅ", "ㄳ"),
    ("ㄴㅈ", "ㄵ"),
    ("ㄴㅎ", "ㄶ"),
    ("ㄹㄱ", "ㄺ"),
    ("ㄹㅁ", "ㄻ"),
    ("ㄹㅂ", "ㄼ"),
    ("ㄹㅅ", "ㄽ"),
    ("ㄹㅌ", "ㄾ"),
    ("ㄹㅍ", "ㄿ"),
    ("ㄹㅎ", "ㅀ"),
    ("ㅂㅅ", "ㅄ"),
];
/// The letters a Korean syllable begins and ends with, in the order of its number.
const FIRST: &str = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
const LAST: &str = "ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ";

/// Names folded so that those meant alike read alike: small letters without their marks, nothing between
/// them, and Korean syllables taken apart, so that one half typed begins the whole.
struct Folding(HashMap<char, &'static str>);
impl Folding {
    fn new() -> Self {
        let letters = |(plain, marked): &(&'static str, &'static str)| {
            let plain = *plain;
            marked.chars().map(move |c| (c, plain)).collect::<Vec<_>>()
        };
        Self(PLAIN.iter().flat_map(letters).collect())
    }
    fn letter(&self, c: char, out: &mut String) {
        match self.0.get(&c) {
            Some(plain) => out.push_str(plain),
            None => out.push(c),
        }
    }
    fn fold(&self, name: &str) -> String {
        let mut out = String::with_capacity(name.len());
        for c in name.chars().flat_map(char::to_lowercase) {
            if let '가'..='힣' = c {
                let n = c as usize - '가' as usize;
                out.extend(FIRST.chars().nth(n / 588));
                out.extend(char::from_u32('ㅏ' as u32 + (n % 588 / 28) as u32));
                if let Some(k) = (n % 28).checked_sub(1) {
                    self.letter(LAST.chars().nth(k).unwrap_or(c), &mut out)
                }
            } else if c.is_alphanumeric() {
                self.letter(c, &mut out)
            }
        }
        out
    }
}

struct Town {
    name: Box<str>,
    /// Its folded names, the one it is shown with first, each on a line of `List::names`.
    names: std::ops::Range<usize>,
    region: Option<u32>,
    country: [u8; 2],
    lat: f64,
    lon: f64,
    people: u64,
}
/// The towns that are lived in, ready to be searched.
pub struct List {
    towns: Vec<Town>,
    names: String,
    regions: Vec<Box<str>>,
    folding: Folding,
}
/// Whether a name of the list says nothing to whoever types: a code of an airport, or a transcription made
/// by machine, which begins small.
fn machine(name: &str) -> bool {
    name.starts_with(|c: char| c.is_ascii_lowercase())
        || matches!(name.len(), 3 | 4) && name.bytes().all(|c| c.is_ascii_uppercase())
}
impl List {
    pub fn new(zip: &[u8], regions: &[u8]) -> Result<Self> {
        let folding = Folding::new();
        let (mut codes, mut named) = (HashMap::new(), vec![]);
        rows(std::str::from_utf8(regions)?, region, |(code, name)| {
            codes.insert(code.to_owned(), named.len() as u32);
            named.push(name.into());
        })?;
        let (mut towns, mut names) = (vec![], String::new());
        rows(&unpack(zip)?, row, |r| {
            if GONE.contains(&r.kind) {
                return;
            }
            let shown = folding.fold(r.name);
            let others = std::iter::once(r.ascii).chain(r.others.split(','));
            let mut own = vec![shown];
            for name in others.filter(|n| !machine(n)) {
                let name = folding.fold(name);
                if !name.is_empty() && !own.contains(&name) {
                    own.push(name)
                }
            }
            let from = names.len();
            names.push_str(&own.join("\n"));
            let country = r.country.as_bytes();
            towns.push(Town {
                name: r.name.into(),
                names: from..names.len(),
                region: codes.get(&format!("{}.{}", r.country, r.region)).copied(),
                country: [country[0], country[1]],
                lat: r.lat,
                lon: r.lon,
                people: r.people,
            });
        })?;
        towns.shrink_to_fit();
        names.shrink_to_fit();
        Ok(Self {
            towns,
            names,
            regions: named,
            folding,
        })
    }
    /// The first towns of which a name begins with `text`, in the given countries or in all when none is
    /// given. The number of people puts them in order, ten times it for a name typed whole and a fifth of it
    /// for a name other than the one shown: so Bled stands before larger towns that begin so, and San
    /// Francisco before Quito, whose full name does.
    pub fn find(&self, text: &str, countries: &[&str]) -> Vec<Value> {
        let text = self.folding.fold(text);
        if text.is_empty() {
            return vec![];
        }
        let weight = |t: &Town| {
            let names = self.names[t.names.clone()].split('\n').enumerate();
            names
                .filter(|(_, name)| name.starts_with(&text))
                .map(|(k, name)| if k == 0 { 5 } else { 1 } * if name == text { 10 } else { 1 })
                .max()
        };
        let mut found = self
            .towns
            .iter()
            .filter(|t| countries.is_empty() || countries.iter().any(|c| c.as_bytes() == t.country))
            .filter_map(|t| Some((weight(t)? * t.people.max(1), t)))
            .collect::<Vec<_>>();
        found.sort_by_key(|&(weight, _)| std::cmp::Reverse(weight));
        found
            .into_iter()
            .take(MOST)
            .map(|(_, t)| {
                let region = t.region.map(|k| &self.regions[k as usize]);
                json!({"name":t.name,"region":region,"country":String::from_utf8_lossy(&t.country),
                    "lat":t.lat,"lon":t.lon,"people":t.people})
            })
            .collect()
    }
}

/// The list a folder under `data/towns/` holds, kept once read: read again when its files are others, and
/// none while it is missing or damaged.
#[derive(Default)]
pub struct Kept(std::sync::Mutex<Option<(Value, Option<List>)>>);
/// The manifest of the newest list fetched whole and the folder it is in.
fn newest(data: &Path) -> Option<(PathBuf, Value)> {
    let whole = |dir: PathBuf| {
        let name = dir.file_name()?.to_str()?;
        if name.starts_with('.') {
            return None;
        }
        let m = pipeline::read_json(&dir.join("manifest.json")).ok()?;
        let files = m["files"].as_array()?;
        let there = files.iter().all(|f| {
            let size = f["name"].as_str().map(|n| dir.join(n).metadata());
            matches!(size, Some(Ok(s)) if Some(s.len()) == f["bytes"].as_u64())
        });
        (files.len() == 2 && there && m["fetched_at"].is_string()).then_some((dir, m))
    };
    fs::read_dir(data.join("towns"))
        .ok()?
        .filter_map(|e| whole(e.ok()?.path()))
        .max_by_key(|(_, m)| m["fetched_at"].as_str().map(str::to_owned))
}
impl Kept {
    /// What the panel asks: whether there is a list, and the towns for a text where one is given.
    pub fn answer(&self, data: &Path, text: Option<&str>, countries: &[&str]) -> Value {
        let none = json!({"list":null,"towns":[]});
        let Some((dir, m)) = newest(data) else {
            return none;
        };
        let about =
            json!({"source":m["source"],"licence":m["licence"],"fetched_at":m["fetched_at"]});
        let Some(text) = text else {
            return json!({"list":about,"towns":[]});
        };
        let file = |kind: &str| {
            let files = m["files"].as_array()?;
            let f = files.iter().find(|f| f["kind"] == kind)?;
            Some((dir.join(f["name"].as_str()?), f))
        };
        // what tells one edition, or a file changed by hand, from another without reading it
        let changed = |kind| {
            let time = file(kind).and_then(|(p, _)| p.metadata().ok()?.modified().ok());
            time.map(|t| format!("{t:?}"))
        };
        let key = json!([m, changed("towns"), changed("regions")]);
        let mut kept = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if kept.as_ref().is_none_or(|(k, _)| *k != key) {
            let read = || -> Result<List> {
                let bytes = |kind| {
                    let (path, meta) = file(kind).with_context(|| format!("no file of {kind}"))?;
                    raw::verify(&path, meta)?;
                    Ok::<_, anyhow::Error>(fs::read(path)?)
                };
                List::new(&bytes("towns")?, &bytes("regions")?)
            };
            let list = read()
                .inspect_err(|e| eprintln!("terrabake serve: the list of towns: {e:#}"))
                .ok();
            *kept = Some((key, list));
        }
        match kept.as_ref().and_then(|(_, list)| list.as_ref()) {
            Some(list) => json!({"list":about,"towns":list.find(text, countries)}),
            None => none,
        }
    }
}

#[cfg(test)]
mod tests;
