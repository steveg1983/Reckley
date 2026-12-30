//! Published exchange rates: the one thing this program fetches for a ledger,
//! and only after the person has said it may.
//!
//! OFF until switched on (the owner, 30 December 2026: "Default as 'off' and if
//! they switch on, we have a pop up for them to confirm"). The answer is a file
//! in this program's own config directory, so it belongs to this Mac and not to
//! the ledger: a ledger sent to somebody else takes no permission with it.
//!
//! It is fetched HERE and not in the window, for `update.rs`'s reason. The
//! window's content policy still admits no outside address at all, and the
//! window cannot name one: it asks for one of three things, and this file writes
//! the address. The switch is read again on every request.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Deserialize;
use serde_json::Value;

/// Present when the link is on. Its contents are never read.
const LINK_FILE: &str = "exchange-rates.on";

/// Today's rates, for about 160 currencies.
const BROAD: &str = "https://api.exchangerate-api.com/v4/latest/GBP";
/// The European Central Bank's published rates, today's and every past day's.
const REFERENCE: &str = "https://api.frankfurter.dev/v1";

/// What the window may ask for. There is no fourth thing, and no address in any.
#[derive(Debug, Deserialize)]
#[serde(tag = "what", rename_all = "camelCase")]
pub enum RatesAsked {
    /// Today, for every currency there is a rate for.
    Latest,
    /// Today, as the central bank publishes it.
    LatestReference,
    /// Every published day in a span, for these currencies.
    History {
        /// Three-letter codes.
        currencies: Vec<String>,
        /// The first day, `YYYY-MM-DD`.
        from: String,
        /// The last day, `YYYY-MM-DD`.
        to: String,
    },
}

/// Whether this Mac may fetch rates, and where that is kept.
pub struct RatesLink {
    home: PathBuf,
}

impl RatesLink {
    /// The link as this config directory has it.
    #[must_use]
    pub fn open(home: PathBuf) -> Self {
        Self { home }
    }

    /// Whether the person has switched it on. Anything unreadable is off.
    #[must_use]
    pub fn is_on(&self) -> bool {
        self.file().is_file()
    }

    /// Switch it on or off, and answer where that leaves it.
    ///
    /// # Errors
    /// A sentence, when the answer could not be kept.
    pub fn set(&self, on: bool) -> Result<bool, String> {
        let done = if on {
            fs::create_dir_all(&self.home).and_then(|()| fs::write(self.file(), "on\n"))
        } else if self.is_on() {
            fs::remove_file(self.file())
        } else {
            Ok(())
        };
        done.map_err(|error| format!("That setting could not be saved on this Mac. ({error})"))?;
        Ok(self.is_on())
    }

    /// The address to ask, or nothing when the link is off or the question is
    /// not one this program asks.
    fn address(&self, asked: &RatesAsked) -> Option<String> {
        if self.is_on() {
            address_of(asked)
        } else {
            None
        }
    }

    /// Fetch what was asked for. `None` is "no rates": the link is off, the Mac
    /// is offline, or the service did not answer. The window has an answer for
    /// all three, and it is the same one.
    pub async fn fetch(&self, asked: &RatesAsked) -> Option<Value> {
        let address = self.address(asked)?;
        match get(&address).await {
            Ok(body) => Some(body),
            Err(error) => {
                eprintln!("reckley-desktop: no exchange rates just now: {error}");
                None
            }
        }
    }

    fn file(&self) -> PathBuf {
        Path::new(&self.home).join(LINK_FILE)
    }
}

/// The address for a question, or nothing when its words are not codes and days.
fn address_of(asked: &RatesAsked) -> Option<String> {
    match asked {
        RatesAsked::Latest => Some(BROAD.to_owned()),
        RatesAsked::LatestReference => Some(format!("{REFERENCE}/latest?base=GBP")),
        RatesAsked::History { currencies, from, to } => {
            let sound = !currencies.is_empty()
                && currencies.iter().all(|code| is_code(code))
                && is_day(from)
                && is_day(to);
            sound.then(|| {
                format!("{REFERENCE}/{from}..{to}?base=GBP&symbols={}", currencies.join(","))
            })
        }
    }
}

fn is_code(text: &str) -> bool {
    text.len() == 3 && text.bytes().all(|byte| byte.is_ascii_uppercase())
}

fn is_day(text: &str) -> bool {
    text.len() == 10
        && text.bytes().enumerate().all(|(at, byte)| {
            if at == 4 || at == 7 {
                byte == b'-'
            } else {
                byte.is_ascii_digit()
            }
        })
}

async fn get(address: &str) -> Result<Value, reqwest::Error> {
    // The web client is built without a cipher library of its own, and refuses
    // to start without one. The updater installs the same one, whichever is first.
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        // An error here means the updater got there in between, which will do.
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    reqwest::Client::builder()
        .https_only(true)
        // The two addresses above and nowhere they might point to.
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(20))
        .build()?
        .get(address)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
mod tests {
    use super::{address_of, RatesAsked, RatesLink, BROAD, REFERENCE};

    fn temp_dir() -> std::path::PathBuf {
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        std::env::temp_dir().join(format!(
            "reckley-rates-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
        ))
    }

    fn history(currencies: &[&str], from: &str, to: &str) -> RatesAsked {
        RatesAsked::History {
            currencies: currencies.iter().map(|code| (*code).to_owned()).collect(),
            from: from.to_owned(),
            to: to.to_owned(),
        }
    }

    #[test]
    fn it_is_off_until_it_is_switched_on_and_off_again_after() {
        let home = temp_dir();
        let link = RatesLink::open(home.clone());
        assert!(!link.is_on());
        assert!(link.address(&RatesAsked::Latest).is_none());

        assert_eq!(link.set(true), Ok(true));
        assert_eq!(link.address(&RatesAsked::Latest).as_deref(), Some(BROAD));
        // It is remembered between launches.
        assert!(RatesLink::open(home.clone()).is_on());

        assert_eq!(link.set(false), Ok(false));
        assert!(link.address(&RatesAsked::Latest).is_none());
        // Off twice is off, not a fault.
        assert_eq!(link.set(false), Ok(false));
        std::fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn the_window_cannot_choose_the_address() {
        assert_eq!(
            address_of(&history(&["USD", "EUR"], "2026-12-01", "2026-12-05")),
            Some(format!("{REFERENCE}/2026-12-01..2026-12-05?base=GBP&symbols=USD,EUR"))
        );
        for (codes, from, to) in [
            (vec![], "2026-12-01", "2026-12-05"),
            (vec!["usd"], "2026-12-01", "2026-12-05"),
            (vec!["USD&x=1"], "2026-12-01", "2026-12-05"),
            (vec!["USD"], "../../else", "2026-12-05"),
            (vec!["USD"], "2026-12-01", "2026-12-05?a"),
        ] {
            assert_eq!(address_of(&history(&codes, from, to)), None);
        }
    }

    #[test]
    fn the_windows_words_are_the_ones_this_reads() {
        let asked: RatesAsked = serde_json::from_str(
            r#"{"what":"history","currencies":["USD"],"from":"2026-12-01","to":"2026-12-02"}"#,
        )
        .unwrap();
        assert!(address_of(&asked).is_some());
        for what in ["latest", "latestReference"] {
            let asked: RatesAsked =
                serde_json::from_str(&format!(r#"{{"what":"{what}"}}"#)).unwrap();
            assert!(address_of(&asked).is_some());
        }
    }
}
