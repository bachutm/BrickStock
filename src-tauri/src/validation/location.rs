use serde::Deserialize;
use thiserror::Error;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocationInput {
    pub code: String,
    pub name: String,
    pub parent_id: Option<i64>,
    pub notes: Option<String>,
    #[serde(default)]
    pub kind: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedLocation {
    pub code: String,
    pub name: String,
    pub parent_id: Option<i64>,
    pub notes: Option<String>,
    pub kind: String,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum LocationValidationError {
    #[error("Numer magazynu jest wymagany")]
    CodeRequired,
    #[error("Numer magazynu może mieć najwyżej 20 znaków")]
    CodeTooLong,
    #[error("Nazwa lokalizacji jest wymagana")]
    NameRequired,
    #[error("Nazwa lokalizacji może mieć najwyżej 120 znaków")]
    NameTooLong,
}

pub fn validate_location_input(
    input: &LocationInput,
) -> Result<ValidatedLocation, LocationValidationError> {
    let code = input.code.trim().to_string();
    if code.is_empty() {
        return Err(LocationValidationError::CodeRequired);
    }
    if code.chars().count() > 20 {
        return Err(LocationValidationError::CodeTooLong);
    }
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(LocationValidationError::NameRequired);
    }
    if name.chars().count() > 120 {
        return Err(LocationValidationError::NameTooLong);
    }
    let kind = match input.kind.as_deref().map(str::trim).unwrap_or("STOCK") {
        "PROMO" => "PROMO".to_string(),
        _ => "STOCK".to_string(),
    };
    Ok(ValidatedLocation {
        code,
        name,
        parent_id: input.parent_id.filter(|id| *id > 0),
        notes: input
            .notes
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string),
        kind,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trims_name() {
        let validated = validate_location_input(&LocationInput {
            code: " 1 ".into(),
            name: " Regał A ".into(),
            parent_id: None,
            notes: Some("  ".into()),
            kind: None,
        })
        .unwrap();
        assert_eq!(validated.code, "1");
        assert_eq!(validated.name, "Regał A");
        assert!(validated.notes.is_none());
    }
}
