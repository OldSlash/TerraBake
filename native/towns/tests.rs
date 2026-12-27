use super::*;
use std::io::Write;

/// A ZIP archive of files, each a name and its text.
fn zip(files: &[(&str, &str)]) -> Vec<u8> {
    let (mut out, mut entries) = (vec![], vec![]);
    for (name, text) in files {
        let mut packer = flate2::write::DeflateEncoder::new(vec![], Default::default());
        packer.write_all(text.as_bytes()).expect("memory");
        let body = packer.finish().expect("memory");
        // from the flags to the lengths of the name and of the extra field, as both records have them
        let mut same = vec![0, 0, 8, 0, 0, 0, 0, 0];
        same.extend(crc32fast::hash(text.as_bytes()).to_le_bytes());
        same.extend((body.len() as u32).to_le_bytes());
        same.extend((text.len() as u32).to_le_bytes());
        same.extend([name.len() as u8, 0, 0, 0]);
        entries.extend(b"PK\x01\x02\x14\0\x14\0");
        entries.extend(&same);
        entries.extend([0; 10]);
        entries.extend((out.len() as u32).to_le_bytes());
        entries.extend(name.as_bytes());
        out.extend(b"PK\x03\x04\x14\0");
        out.extend(&same);
        out.extend(name.as_bytes());
        out.extend(body);
    }
    let at = out.len() as u32;
    out.extend(&entries);
    out.extend(b"PK\x05\x06\0\0\0\0");
    out.extend([files.len() as u8, 0, files.len() as u8, 0]);
    out.extend((entries.len() as u32).to_le_bytes());
    out.extend(at.to_le_bytes());
    out.extend([0, 0]);
    out
}
fn line(name: &str, others: &str, country: &str, region: &str, people: u64, kind: &str) -> String {
    let plain: String = name.chars().filter(char::is_ascii).collect();
    format!(
        "1\t{name}\t{plain}\t{others}\t10.5\t-20.25\tP\t{kind}\t{country}\t\t{region}\t\t\t\t{people}\t\t1\tZone\t2026-01-01\n"
    )
}
const REGIONS: &str = "US.CA\tCalifornia\tCalifornia\t1\nUS.MA\tMassachusetts\tMassachusetts\t2\nTH.40\tBangkok\tBangkok\t3\n";

fn list() -> List {
    let rows = [
        line(
            "Bangkok",
            "BKK,Krung Thep,bngqwq,Банкок,Банґкок,バンコク,방콕,กรุงเทพมหานคร",
            "TH",
            "40",
            5_104_476,
            "PPLC",
        ),
        line("Bang", "", "TH", "99", 700, "PPL"),
        line("Bangui", "Банги", "CF", "", 812_407, "PPLC"),
        line("Munich", "Muenchen,München", "DE", "02", 1_260_391, "PPLA"),
        line("Münchenstein", "", "CH", "BL", 12_110, "PPL"),
        line("San Francisco", "SF", "US", "CA", 827_526, "PPLA2"),
        line(
            "Quito",
            "San Francisco de Quito",
            "EC",
            "18",
            2_781_641,
            "PPLC",
        ),
        line("Bled", "", "SI", "03", 5_252, "PPLA"),
        line("Bledos", "", "MX", "24", 20_000, "PPL"),
        line("Łódź", "Lodz", "PL", "74", 768_755, "PPLA"),
        line("Lodja", "", "CD", "", 68_244, "PPL"),
        line("Stoke-on-Trent", "", "GB", "ENG", 258_366, "PPL"),
        line("Boston", "BOS,Бостон", "US", "MA", 653_833, "PPLA"),
        line("Boston", "", "GB", "ENG", 45_339, "PPL"),
        line("L'Aquila", "", "IT", "01", 0, "PPLA"),
        line("Oldtown", "", "US", "CA", 90_000, "PPLQ"),
    ];
    let many = (0..12).map(|n| line(&format!("Newtown {n}"), "", "US", "CA", 1000 + n, "PPL"));
    let text = rows.into_iter().chain(many).collect::<String>();
    List::new(&zip(&[("cities500.txt", &text)]), REGIONS.as_bytes()).expect("a list")
}
fn names(found: &[Value]) -> Vec<&str> {
    found.iter().filter_map(|t| t["name"].as_str()).collect()
}

#[test]
fn an_archive_of_one_file_and_nothing_else() {
    let good = zip(&[("a.txt", "one\ntwo\n")]);
    assert_eq!(unpack(&good).expect("text"), "one\ntwo\n");
    let mut commented = good.clone();
    let n = commented.len();
    commented[n - 2] = 5;
    commented.extend(b"hello");
    assert_eq!(unpack(&commented).expect("text"), "one\ntwo\n");
    let refused = |bytes: &[u8]| format!("{:#}", unpack(bytes).expect_err("refused"));
    for n in 0..good.len() {
        unpack(&good[..n]).expect_err("cut off");
        unpack(&good[n + 1..]).expect_err("cut off");
    }
    assert!(refused(b"<html>no such file, and a text of some length</html>").contains("not a ZIP"));
    assert!(refused(&zip(&[("a", "1"), ("b", "2")])).contains("one file"));
    let entry = good
        .windows(4)
        .position(|w| w == b"PK\x01\x02")
        .expect("entry");
    let mut wrong = good.clone();
    wrong[entry + 16] ^= 1;
    assert!(refused(&wrong).contains("CRC-32"));
    let mut locked = good.clone();
    locked[entry + 8] = 1;
    assert!(refused(&locked).contains("encrypted"));
}

#[test]
fn rows_of_towns_and_regions_checked() {
    let good = line("Town", "", "US", "CA", 600, "PPL");
    let count = |text: &str| check_towns(&zip(&[("t", text)]));
    assert_eq!(count(&good.repeat(3)).expect("rows"), 3);
    for (from, to) in [
        ("\t10.5\t", "\t91\t"),
        ("\t10.5\t", "\tNaN\t"),
        ("\t-20.25\t", "\t-180.5\t"),
        ("\tTown\tTown\t", "\t\t\t"),
        ("\tUS\t", "\tUSA\t"),
        ("\t600\t", "\tmany\t"),
        ("\tZone", ""),
    ] {
        let bad = good.replacen(from, to, 1);
        assert_ne!(bad, good, "{from}");
        let said = format!("{:#}", count(&format!("{good}{bad}")).expect_err(to));
        assert!(said.contains("row 2"), "{said}");
    }
    count("").expect_err("no rows");
    assert_eq!(check_regions(REGIONS.as_bytes()).expect("rows"), 3);
    check_regions(b"US.MA\t\t\t2\n").expect_err("no name");
    check_regions(b"<html></html>").expect_err("a page");
}

#[test]
fn names_folded_alike() {
    let folding = Folding::new();
    let fold = |s: &str| folding.fold(s);
    for (plain, marked) in PLAIN {
        for c in marked.chars() {
            assert_eq!(fold(&c.to_string()), plain, "{c}");
            assert!(
                fold(&c.to_uppercase().to_string()).starts_with(plain),
                "{c}"
            );
        }
    }
    let letters = PLAIN.iter().map(|(_, m)| m.chars().count()).sum::<usize>();
    assert_eq!(folding.0.len(), letters, "a letter stands twice");
    assert_eq!(fold("Stoke-on-Trent"), fold("stoke on trent"));
    assert_eq!(fold("L’Aquila"), fold("l'aquila"));
    assert_eq!(fold("St. John's"), "stjohns");
    assert_eq!(fold("e\u{301}"), "e");
    assert_eq!(fold("İzmir"), "izmir");
    assert_ne!(fold("が"), fold("か"));
    // what stands in the field while 방콕 is typed
    for typed in ["ㅂ", "바", "방", "방ㅋ", "방코", "방콕"] {
        assert!(fold("방콕").starts_with(&fold(typed)), "{typed}");
    }
    assert!(fold("바나나").starts_with(&fold("반")));
    assert!(fold("닭섬").starts_with(&fold("달ㄱ")));
}

#[test]
fn towns_found_and_ordered() {
    let list = list();
    let find = |text: &str| list.find(text, &[]);
    for text in ["bang", "БАНГ", "банк", "バンコ", "방콕", "กรุง", "krung"] {
        assert!(names(&find(text)).contains(&"Bangkok"), "{text}");
    }
    assert_eq!(names(&find("bang"))[..2], ["Bangkok", "Bangui"]);
    assert_eq!(names(&find("munch"))[..2], ["Munich", "Münchenstein"]);
    assert_eq!(names(&find("san fr")), ["San Francisco", "Quito"]);
    assert_eq!(names(&find("bled")), ["Bled", "Bledos"]);
    assert_eq!(names(&find("lodz")), ["Łódź"]);
    assert_eq!(names(&find("stoke on trent")), ["Stoke-on-Trent"]);
    assert_eq!(
        names(&find("laquila")),
        ["L'Aquila"],
        "nobody counted there"
    );
    for nothing in ["oldtown", "bkk", "bngq", "zzz", "", "-"] {
        assert_eq!(names(&find(nothing)), [""; 0], "{nothing}");
    }
    assert_eq!(names(&find("newtown")).len(), MOST);
    assert_eq!(find("newtown")[0]["name"], "Newtown 11");
    let expected = json!({"name":"Boston","region":"Massachusetts","country":"US","lat":10.5,"lon":-20.25,"people":653_833});
    assert_eq!(find("boston")[0], expected);
    let there = list.find("boston", &["GB", "UA"]);
    assert_eq!(there.len(), 1);
    assert_eq!(
        (&there[0]["country"], &there[0]["region"]),
        (&json!("GB"), &Value::Null)
    );
}
