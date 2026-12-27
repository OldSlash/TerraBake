//! A small list of towns in the form of GeoNames' files, for the tests of its fetch and its search.
use anyhow::Result;
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};

const TOWNS: &str = "\
1609350\tBangkok\tBangkok\tBKK,Krung Thep,Банкок,バンコク,방콕\t13.75398\t100.50144\tP\tPPLC\tTH\t\t40\t\t\t\t5104476\t\t12\tAsia/Bangkok\t2026-01-01
4930956\tBoston\tBoston\tBOS,Бостон\t42.35843\t-71.05977\tP\tPPLA\tUS\t\tMA\t025\t\t\t653833\t14\t38\tAmerica/New_York\t2026-01-01
2655138\tBoston\tBoston\t\t52.97633\t-0.02664\tP\tPPL\tGB\t\tENG\tH7\t\t\t45339\t\t5\tEurope/London\t2026-01-01
";
pub const REGIONS: &str =
    "TH.40\tBangkok\tBangkok\t1609348\nUS.MA\tMassachusetts\tMassachusetts\t6254926\n";

/// The archive of the towns, a ZIP with one deflated file.
pub fn archive() -> Result<Vec<u8>> {
    let name = b"cities500.txt";
    let mut packer = flate2::write::DeflateEncoder::new(vec![], Default::default());
    packer.write_all(TOWNS.as_bytes())?;
    let body = packer.finish()?;
    // from the flags to the lengths of the name and of the extra field, as both records have them
    let mut same = vec![0, 0, 8, 0, 0, 0, 0, 0];
    same.extend(crc32fast::hash(TOWNS.as_bytes()).to_le_bytes());
    same.extend((body.len() as u32).to_le_bytes());
    same.extend((TOWNS.len() as u32).to_le_bytes());
    same.extend([name.len() as u8, 0, 0, 0]);
    let mut out = [b"PK\x03\x04\x14\0", &same[..], name, &body].concat();
    let at = out.len() as u32;
    // the entry: no comment, on disk 0, no attributes, its file at 0
    let entry = [b"PK\x01\x02\x14\0\x14\0", &same[..], &[0; 14], name].concat();
    out.extend(&entry);
    out.extend(b"PK\x05\x06\0\0\0\0\x01\0\x01\0");
    out.extend((entry.len() as u32).to_le_bytes());
    out.extend(at.to_le_bytes());
    out.extend([0, 0]);
    Ok(out)
}

/// The shipped settings with the address of another server, written to `to`.
pub fn settings(server: &str, to: &Path) -> Result<PathBuf> {
    let text = fs::read_to_string(crate::repo().join("towns.toml"))?;
    let shipped = "https://download.geonames.org/export/dump/";
    anyhow::ensure!(text.contains(shipped), "another address in towns.toml");
    fs::write(to, text.replace(shipped, &format!("{server}/")))?;
    Ok(to.to_owned())
}
