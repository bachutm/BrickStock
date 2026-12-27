use serde::Deserialize;
use thiserror::Error;

#[derive(Debug, Clone, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct CustomerDraft {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub nick: Option<String>,
    #[serde(default)]
    pub company: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub address: Option<String>,
    #[serde(default)]
    pub street: Option<String>,
    #[serde(default)]
    pub postal_code: Option<String>,
    #[serde(default)]
    pub city: Option<String>,
    #[serde(default)]
    pub country: Option<String>,
    #[serde(default)]
    pub shipping_note: Option<String>,
    #[serde(default)]
    pub nip: Option<String>,
    #[serde(default)]
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SaleLineInput {
    pub inventory_item_id: i64,
    pub sale_price_grosze: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleInput {
    pub inventory_item_id: i64,
    pub sale_date: String,
    pub channel: Option<String>,
    pub sale_price_grosze: i64,
    pub commission_grosze: i64,
    pub shipping_cost_grosze: i64,
    pub packaging_cost_grosze: i64,
    pub other_costs_grosze: i64,
    pub notes: Option<String>,
    #[serde(default)]
    pub customer_id: Option<i64>,
    #[serde(default)]
    pub customer: Option<CustomerDraft>,
    #[serde(default)]
    pub gift_inventory_item_ids: Vec<i64>,
    #[serde(default)]
    pub extra_items: Vec<SaleLineInput>,
    #[serde(default)]
    pub payment_method: Option<String>,
    #[serde(default)]
    pub shipping_method: Option<String>,
    #[serde(default)]
    pub sale_kind: Option<String>,
    #[serde(default)]
    pub shipping_charged_grosze: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedSale {
    pub inventory_item_id: i64,
    pub sale_date: String,
    pub channel: Option<String>,
    pub sale_price_grosze: i64,
    pub commission_grosze: i64,
    pub shipping_cost_grosze: i64,
    pub packaging_cost_grosze: i64,
    pub other_costs_grosze: i64,
    pub notes: Option<String>,
    pub customer_id: Option<i64>,
    pub customer: Option<CustomerDraft>,
    pub gift_inventory_item_ids: Vec<i64>,
    pub extra_items: Vec<SaleLineInput>,
    pub payment_method: Option<String>,
    pub shipping_method: Option<String>,
    pub sale_kind: String,
    pub shipping_charged_grosze: i64,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum SaleValidationError {
    #[error("Egzemplarz jest wymagany")]
    ItemRequired,
    #[error("Data sprzedaży musi mieć format RRRR-MM-DD")]
    InvalidDate,
    #[error("Cena sprzedaży nie może być ujemna")]
    NegativeSalePrice,
    #[error("Prowizja nie może być ujemna")]
    NegativeCommission,
    #[error("Koszt wysyłki nie może być ujemny")]
    NegativeShipping,
    #[error("Koszt opakowania nie może być ujemny")]
    NegativePackaging,
    #[error("Inne koszty nie mogą być ujemne")]
    NegativeOther,
    #[error("Imię i nazwisko klienta jest wymagane")]
    CustomerRequired,
}

pub fn validate_sale_input(input: &SaleInput) -> Result<ValidatedSale, SaleValidationError> {
    if input.inventory_item_id <= 0 {
        return Err(SaleValidationError::ItemRequired);
    }
    let sale_date = input.sale_date.trim();
    if !is_iso_date(sale_date) {
        return Err(SaleValidationError::InvalidDate);
    }
    if input.sale_price_grosze < 0 {
        return Err(SaleValidationError::NegativeSalePrice);
    }
    if input.commission_grosze < 0 {
        return Err(SaleValidationError::NegativeCommission);
    }
    if input.shipping_cost_grosze < 0 {
        return Err(SaleValidationError::NegativeShipping);
    }
    if input.packaging_cost_grosze < 0 {
        return Err(SaleValidationError::NegativePackaging);
    }
    if input.other_costs_grosze < 0 {
        return Err(SaleValidationError::NegativeOther);
    }
    if input.shipping_charged_grosze < 0 {
        return Err(SaleValidationError::NegativeShipping);
    }
    let customer_id = input.customer_id.filter(|id| *id > 0);
    let customer = match &input.customer {
        Some(draft) => {
            let name = draft.name.trim();
            if name.is_empty() && customer_id.is_none() {
                return Err(SaleValidationError::CustomerRequired);
            }
            if name.is_empty() {
                None
            } else {
                Some(CustomerDraft {
                    name: name.to_string(),
                    nick: empty_to_none(draft.nick.as_deref()),
                    company: empty_to_none(draft.company.as_deref()),
                    phone: empty_to_none(draft.phone.as_deref()),
                    email: empty_to_none(draft.email.as_deref()),
                    address: empty_to_none(draft.address.as_deref()),
                    street: empty_to_none(draft.street.as_deref()),
                    postal_code: empty_to_none(draft.postal_code.as_deref()),
                    city: empty_to_none(draft.city.as_deref()),
                    country: empty_to_none(draft.country.as_deref()),
                    shipping_note: empty_to_none(draft.shipping_note.as_deref()),
                    nip: empty_to_none(draft.nip.as_deref()),
                    notes: empty_to_none(draft.notes.as_deref()),
                })
            }
        }
        None => None,
    };
    if customer_id.is_none() && customer.is_none() {
        return Err(SaleValidationError::CustomerRequired);
    }

    Ok(ValidatedSale {
        inventory_item_id: input.inventory_item_id,
        sale_date: sale_date.to_string(),
        channel: empty_to_none(input.channel.as_deref()),
        sale_price_grosze: input.sale_price_grosze,
        commission_grosze: input.commission_grosze,
        shipping_cost_grosze: input.shipping_cost_grosze,
        packaging_cost_grosze: input.packaging_cost_grosze,
        other_costs_grosze: input.other_costs_grosze,
        notes: empty_to_none(input.notes.as_deref()),
        customer_id,
        customer,
        gift_inventory_item_ids: {
            let mut ids = Vec::new();
            for id in &input.gift_inventory_item_ids {
                if *id > 0 && *id != input.inventory_item_id && !ids.contains(id) {
                    ids.push(*id);
                }
            }
            ids
        },
        extra_items: {
            let mut lines = Vec::new();
            for line in &input.extra_items {
                if line.inventory_item_id <= 0
                    || line.inventory_item_id == input.inventory_item_id
                    || lines
                        .iter()
                        .any(|row: &SaleLineInput| row.inventory_item_id == line.inventory_item_id)
                {
                    continue;
                }
                if line.sale_price_grosze < 0 {
                    return Err(SaleValidationError::NegativeSalePrice);
                }
                lines.push(line.clone());
            }
            lines
        },
        payment_method: empty_to_none(input.payment_method.as_deref()),
        shipping_method: empty_to_none(input.shipping_method.as_deref()),
        sale_kind: normalize_sale_kind(input.sale_kind.as_deref()),
        shipping_charged_grosze: input.shipping_charged_grosze,
    })
}

fn normalize_sale_kind(value: Option<&str>) -> String {
    match value.map(str::trim) {
        Some("PRIVATE_ASSET") => "PRIVATE_ASSET".into(),
        _ => "UNREGISTERED_ACTIVITY".into(),
    }
}

fn empty_to_none(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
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
    let max_day = match month {
        2 if year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    };
    day <= max_day && (1932..=2100).contains(&year)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_valid_sale() {
        let input = SaleInput {
            inventory_item_id: 1,
            sale_date: "2024-08-01".into(),
            channel: Some(" Allegro ".into()),
            sale_price_grosze: 25_000,
            commission_grosze: 2_500,
            shipping_cost_grosze: 1_000,
            packaging_cost_grosze: 200,
            other_costs_grosze: 0,
            notes: None,
            customer_id: None,
            customer: Some(CustomerDraft {
                name: "Jan Test".into(),
                ..Default::default()
            }),
            gift_inventory_item_ids: vec![],
            extra_items: vec![],
            payment_method: None,
            shipping_method: None,
            sale_kind: None,
            shipping_charged_grosze: 0,
        };
        let validated = validate_sale_input(&input).unwrap();
        assert_eq!(validated.channel.as_deref(), Some("Allegro"));
    }

    #[test]
    fn rejects_negative_commission() {
        let input = SaleInput {
            inventory_item_id: 1,
            sale_date: "2024-08-01".into(),
            channel: None,
            sale_price_grosze: 100,
            commission_grosze: -1,
            shipping_cost_grosze: 0,
            packaging_cost_grosze: 0,
            other_costs_grosze: 0,
            notes: None,
            customer_id: Some(1),
            customer: None,
            gift_inventory_item_ids: vec![],
            extra_items: vec![],
            payment_method: None,
            shipping_method: None,
            sale_kind: None,
            shipping_charged_grosze: 0,
        };
        assert_eq!(
            validate_sale_input(&input),
            Err(SaleValidationError::NegativeCommission)
        );
    }
}
