use serde::Deserialize;
use thiserror::Error;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductInput {
    pub sku: String,
    pub name: String,
    pub product_type: String,
    pub series: Option<String>,
    pub release_year: Option<i32>,
    pub piece_count: Option<i32>,
    pub image_path: Option<String>,
    pub description: Option<String>,
    pub notes: Option<String>,
    #[serde(default)]
    pub wanted: bool,
    #[serde(default)]
    pub wanted_price_grosze: Option<i64>,
    #[serde(default)]
    pub wanted_qty: Option<i32>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedProduct {
    pub sku: String,
    pub name: String,
    pub product_type: String,
    pub series: Option<String>,
    pub release_year: Option<i32>,
    pub piece_count: Option<i32>,
    pub image_path: Option<String>,
    pub description: Option<String>,
    pub notes: Option<String>,
    pub wanted: bool,
    pub wanted_price_grosze: Option<i64>,
    pub wanted_qty: i32,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum ValidationError {
    #[error("SKU jest wymagane")]
    SkuRequired,
    #[error("SKU może mieć najwyżej 64 znaki")]
    SkuTooLong,
    #[error("Nazwa jest wymagana")]
    NameRequired,
    #[error("Nazwa może mieć najwyżej 200 znaków")]
    NameTooLong,
    #[error("Typ produktu jest nieprawidłowy")]
    InvalidType,
    #[error("Rok wydania musi być w zakresie 1932–2100")]
    InvalidYear,
    #[error("Liczba elementów nie może być ujemna")]
    NegativePieces,
    #[error("Cena Wanted nie może być ujemna")]
    NegativeWantedPrice,
    #[error("Ilość na liście życzeń musi być od 1 do 999")]
    InvalidWantedQty,
}

pub fn validate_product_input(input: &ProductInput) -> Result<ValidatedProduct, ValidationError> {
    let sku = input.sku.trim().to_string();
    if sku.is_empty() {
        return Err(ValidationError::SkuRequired);
    }
    if sku.chars().count() > 64 {
        return Err(ValidationError::SkuTooLong);
    }

    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(ValidationError::NameRequired);
    }
    if name.chars().count() > 200 {
        return Err(ValidationError::NameTooLong);
    }

    let product_type = normalize_type_input(&input.product_type)?;

    if let Some(year) = input.release_year {
        if !(1932..=2100).contains(&year) {
            return Err(ValidationError::InvalidYear);
        }
    }

    if let Some(pieces) = input.piece_count {
        if pieces < 0 {
            return Err(ValidationError::NegativePieces);
        }
    }
    if let Some(price) = input.wanted_price_grosze {
        if price < 0 {
            return Err(ValidationError::NegativeWantedPrice);
        }
    }
    let wanted_qty = input.wanted_qty.unwrap_or(1);
    if !(1..=999).contains(&wanted_qty) {
        return Err(ValidationError::InvalidWantedQty);
    }

    Ok(ValidatedProduct {
        sku,
        name,
        product_type,
        series: empty_to_none(input.series.as_deref()),
        release_year: input.release_year,
        piece_count: input.piece_count,
        image_path: empty_to_none(input.image_path.as_deref()),
        description: empty_to_none(input.description.as_deref()),
        notes: empty_to_none(input.notes.as_deref()),
        wanted: input.wanted,
        wanted_price_grosze: input.wanted_price_grosze.filter(|price| *price >= 0),
        wanted_qty,
    })
}

fn empty_to_none(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

fn normalize_type_input(raw: &str) -> Result<String, ValidationError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(ValidationError::InvalidType);
    }
    if let Some(name) = crate::db::product_types::custom_name_from_code(trimmed) {
        if name.chars().count() > 64 || name.contains(':') {
            return Err(ValidationError::InvalidType);
        }
        return Ok(crate::db::product_types::custom_code(name));
    }
    let upper = trimmed.to_ascii_uppercase();
    if crate::db::product_types::is_builtin_product_type(&upper) {
        return Ok(upper);
    }
    // Surowa nazwa własna — serwis domknie CUSTOM: po sprawdzeniu w bazie.
    if trimmed.chars().count() > 64 || trimmed.contains(':') {
        return Err(ValidationError::InvalidType);
    }
    Ok(crate::db::product_types::custom_code(trimmed))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> ProductInput {
        ProductInput {
            sku: " 75301 ".into(),
            name: " X-Wing ".into(),
            product_type: "set".into(),
            series: Some(" Star Wars ".into()),
            release_year: Some(2021),
            piece_count: Some(185),
            image_path: Some("".into()),
            description: None,
            notes: Some("  ".into()),
            wanted: false,
            wanted_price_grosze: None,
            wanted_qty: None,
        }
    }

    #[test]
    fn accepts_trimmed_set() {
        let validated = validate_product_input(&sample()).unwrap();
        assert_eq!(validated.sku, "75301");
        assert_eq!(validated.name, "X-Wing");
        assert_eq!(validated.product_type, "SET");
        assert_eq!(validated.series.as_deref(), Some("Star Wars"));
        assert!(validated.image_path.is_none());
        assert!(validated.notes.is_none());
    }

    #[test]
    fn rejects_blank_sku_and_bad_type() {
        let mut input = sample();
        input.sku = " ".into();
        assert_eq!(
            validate_product_input(&input),
            Err(ValidationError::SkuRequired)
        );
        input.sku = "SW0001".into();
        input.product_type = "MINIFIG".into();
        assert_eq!(
            validate_product_input(&input).unwrap().product_type,
            "CUSTOM:MINIFIG"
        );
        input.product_type = "FOO:BAR".into();
        assert_eq!(
            validate_product_input(&input),
            Err(ValidationError::InvalidType)
        );
        input.product_type = "PART".into();
        assert!(validate_product_input(&input).is_ok());
        input.product_type = "BOOK".into();
        assert_eq!(validate_product_input(&input).unwrap().product_type, "BOOK");
        input.product_type = "Naklejka".into();
        assert_eq!(
            validate_product_input(&input).unwrap().product_type,
            "CUSTOM:Naklejka"
        );
    }

    #[test]
    fn rejects_negative_wanted_price() {
        let mut input = sample();
        input.wanted_price_grosze = Some(-1);
        assert_eq!(
            validate_product_input(&input),
            Err(ValidationError::NegativeWantedPrice)
        );
    }

    #[test]
    fn rejects_wanted_qty_out_of_range() {
        let mut input = sample();
        input.wanted_qty = Some(0);
        assert_eq!(
            validate_product_input(&input),
            Err(ValidationError::InvalidWantedQty)
        );
        input.wanted_qty = Some(1000);
        assert_eq!(
            validate_product_input(&input),
            Err(ValidationError::InvalidWantedQty)
        );
        input.wanted_qty = Some(3);
        assert_eq!(validate_product_input(&input).unwrap().wanted_qty, 3);
    }
}
