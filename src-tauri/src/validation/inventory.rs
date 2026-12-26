use serde::Deserialize;
use thiserror::Error;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryCreateInput {
    pub product_id: i64,
    pub purchase_price_grosze: i64,
    pub purchase_date: Option<String>,
    pub purchase_source: Option<String>,
    pub condition_label: Option<String>,
    pub market_value_grosze: i64,
    pub location_id: Option<i64>,
    pub status: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryUpdateInput {
    pub purchase_price_grosze: i64,
    pub purchase_date: Option<String>,
    pub purchase_source: Option<String>,
    pub condition_label: Option<String>,
    pub market_value_grosze: i64,
    pub location_id: Option<i64>,
    pub status: String,
    pub notes: Option<String>,
    #[serde(default)]
    pub received_free: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedInventoryCreate {
    pub product_id: i64,
    pub purchase_price_grosze: i64,
    pub purchase_date: Option<String>,
    pub purchase_source: Option<String>,
    pub condition_label: Option<String>,
    pub market_value_grosze: i64,
    pub location_id: Option<i64>,
    pub status: String,
    pub notes: Option<String>,
    pub allocated_extra_grosze: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedInventoryUpdate {
    pub purchase_price_grosze: i64,
    pub purchase_date: Option<String>,
    pub purchase_source: Option<String>,
    pub condition_label: Option<String>,
    pub market_value_grosze: i64,
    pub location_id: Option<i64>,
    pub status: String,
    pub notes: Option<String>,
    pub received_free: bool,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum InventoryValidationError {
    #[error("Produkt jest wymagany")]
    ProductRequired,
    #[error("Cena zakupu nie może być ujemna")]
    NegativePurchasePrice,
    #[error("Wartość rynkowa nie może być ujemna")]
    NegativeMarketValue,
    #[error("Data zakupu musi mieć format RRRR-MM-DD")]
    InvalidPurchaseDate,
    #[error("Status musi być IN_STOCK, RESERVED albo SOLD")]
    InvalidStatus,
    #[error("Nie można ustawić statusu SOLD poza modułem sprzedaży")]
    SoldViaUpdateBlocked,
}

pub fn validate_inventory_create(
    input: &InventoryCreateInput,
) -> Result<ValidatedInventoryCreate, InventoryValidationError> {
    if input.product_id <= 0 {
        return Err(InventoryValidationError::ProductRequired);
    }
    if input.purchase_price_grosze < 0 {
        return Err(InventoryValidationError::NegativePurchasePrice);
    }
    if input.market_value_grosze < 0 {
        return Err(InventoryValidationError::NegativeMarketValue);
    }
    let purchase_date = validate_optional_date(input.purchase_date.as_deref())?;
    let status = normalize_create_status(input.status.as_deref())?;

    Ok(ValidatedInventoryCreate {
        product_id: input.product_id,
        purchase_price_grosze: input.purchase_price_grosze,
        purchase_date,
        purchase_source: empty_to_none(input.purchase_source.as_deref()),
        condition_label: empty_to_none(input.condition_label.as_deref()),
        market_value_grosze: input.market_value_grosze,
        location_id: input.location_id.filter(|id| *id > 0),
        status,
        notes: empty_to_none(input.notes.as_deref()),
        allocated_extra_grosze: 0,
    })
}

pub fn validate_inventory_update(
    input: &InventoryUpdateInput,
) -> Result<ValidatedInventoryUpdate, InventoryValidationError> {
    if input.purchase_price_grosze < 0 {
        return Err(InventoryValidationError::NegativePurchasePrice);
    }
    if input.market_value_grosze < 0 {
        return Err(InventoryValidationError::NegativeMarketValue);
    }
    let purchase_date = validate_optional_date(input.purchase_date.as_deref())?;
    let status = normalize_update_status(&input.status)?;

    Ok(ValidatedInventoryUpdate {
        purchase_price_grosze: input.purchase_price_grosze,
        purchase_date,
        purchase_source: empty_to_none(input.purchase_source.as_deref()),
        condition_label: empty_to_none(input.condition_label.as_deref()),
        market_value_grosze: input.market_value_grosze,
        location_id: input.location_id.filter(|id| *id > 0),
        status,
        notes: empty_to_none(input.notes.as_deref()),
        received_free: input.received_free,
    })
}

fn normalize_create_status(
    status: Option<&str>,
) -> Result<String, InventoryValidationError> {
    let value = status.unwrap_or("IN_STOCK").trim().to_uppercase();
    match value.as_str() {
        "IN_STOCK" | "RESERVED" => Ok(value),
        "SOLD" => Err(InventoryValidationError::SoldViaUpdateBlocked),
        _ => Err(InventoryValidationError::InvalidStatus),
    }
}

fn normalize_update_status(status: &str) -> Result<String, InventoryValidationError> {
    let value = status.trim().to_uppercase();
    match value.as_str() {
        "IN_STOCK" | "RESERVED" => Ok(value),
        "SOLD" => Err(InventoryValidationError::SoldViaUpdateBlocked),
        _ => Err(InventoryValidationError::InvalidStatus),
    }
}

fn validate_optional_date(
    value: Option<&str>,
) -> Result<Option<String>, InventoryValidationError> {
    let Some(raw) = value.map(str::trim).filter(|v| !v.is_empty()) else {
        return Ok(None);
    };
    if !is_iso_date(raw) {
        return Err(InventoryValidationError::InvalidPurchaseDate);
    }
    Ok(Some(raw.to_string()))
}

fn is_iso_date(value: &str) -> bool {
    let Some((y, rest)) = value.split_once('-') else {
        return false;
    };
    let Some((m, d)) = rest.split_once('-') else {
        return false;
    };
    if y.len() != 4 || m.len() != 2 || d.len() != 2 {
        return false;
    }
    let Ok(year) = y.parse::<i32>() else {
        return false;
    };
    let Ok(month) = m.parse::<u32>() else {
        return false;
    };
    let Ok(day) = d.parse::<u32>() else {
        return false;
    };
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return false;
    }
    // lekka walidacja kalendarza bez chrono
    let max_day = match month {
        2 if year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    };
    day <= max_day && (1932..=2100).contains(&year)
}

fn empty_to_none(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_status_to_in_stock() {
        let input = InventoryCreateInput {
            product_id: 1,
            purchase_price_grosze: 100,
            purchase_date: Some("2024-01-02".into()),
            purchase_source: None,
            condition_label: None,
            market_value_grosze: 150,
            location_id: None,
            status: None,
            notes: None,
        };
        let validated = validate_inventory_create(&input).unwrap();
        assert_eq!(validated.status, "IN_STOCK");
    }

    #[test]
    fn blocks_sold_status_in_update() {
        let input = InventoryUpdateInput {
            purchase_price_grosze: 100,
            purchase_date: None,
            purchase_source: None,
            condition_label: None,
            market_value_grosze: 100,
            location_id: None,
            status: "SOLD".into(),
            notes: None,
            received_free: false,
        };
        assert_eq!(
            validate_inventory_update(&input),
            Err(InventoryValidationError::SoldViaUpdateBlocked)
        );
    }
}
