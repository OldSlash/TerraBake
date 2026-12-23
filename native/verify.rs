//! The check of written tiles before a bake or a publication puts them in place.
use super::*;
use settings::Bake;

pub(super) mod seams;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, clap::ValueEnum)]
pub(super) enum Verify {
    #[default]
    Full,
    Fast,
    Crc,
}

impl Verify {
    pub(super) fn city(
        self,
        file: fs::File,
        cancel: &AtomicBool,
    ) -> Result<terrabake_reader::Selection> {
        let mask = match self {
            Self::Full => terrabake_reader::ALL,
            // Segments, water lines and walls carry cut identities.
            Self::Fast => (1 << 1) | (1 << 3) | (1 << 6),
            Self::Crc => 0,
        };
        terrabake_reader::verify_open_file(file, mask, cancel)
    }

    pub(super) fn baked(
        self,
        path: &Path,
        g: &Grid,
        ts: &[Q],
        release: &str,
        config: &Bake,
        cancel: &AtomicBool,
    ) -> Result<()> {
        let mut ordered = ts.to_vec();
        ordered.sort_unstable_by_key(|&[i, j]| (j, i));
        let mut seams = seams::Strip::new(g, ts);
        let settings = pipeline::header_settings(config);
        for t in ordered {
            check(cancel)?;
            let p = path.join(pipeline::stem(t));
            let tile = self
                .city(fs::File::open(p.with_extension("city.parquet"))?, cancel)
                .with_context(|| p.display().to_string())?;
            pipeline::verify_city_and_extras(
                || fs::File::open(p.with_extension("extras.parquet")).context("open extras"),
                &tile.header,
                g,
                t,
                release,
                &settings,
                &config.extras,
                self,
            )
            .with_context(|| p.display().to_string())?;
            join::read_sources(&p, &tile.header, None).with_context(|| p.display().to_string())?;
            if self != Self::Crc {
                seams.add(t, &tile.header, tile.rows)?;
            }
        }
        seams.finish()
    }
}
