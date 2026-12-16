//! Tryb listy: magazyn / wanted / both.

use super::DbError;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ListMode {
    Stock,
    Wanted,
    Both,
}

impl ListMode {
    pub fn parse(raw: &str) -> Result<Self, DbError> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "stock" | "owned" | "magazyn" | "false" | "0" => Ok(Self::Stock),
            "wanted" | "wishlist" | "true" | "1" => Ok(Self::Wanted),
            "both" | "oba" | "all" => Ok(Self::Both),
            _ => Err(DbError::Business(
                "Tryb musi być: stock, wanted albo both".into(),
            )),
        }
    }

    pub fn include_stock(self) -> bool {
        matches!(self, Self::Stock | Self::Both)
    }

    pub fn include_wanted(self) -> bool {
        matches!(self, Self::Wanted | Self::Both)
    }

    pub fn wanted_only(self) -> bool {
        matches!(self, Self::Wanted)
    }
}
