use serde::Deserialize;
use thiserror::Error;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseLineInput {
    pub product_id: i64,
    pub quantity: i32,
    /// Jedna kwota (dla wszystkich sztuk) albo dokładnie `quantity` kwot.
    pub unit_costs_grosze: Vec<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseInput {
    pub vendor: Option<String>,
    pub purchase_date: String,
    pub order_number: Option<String>,
    pub extra_costs_grosze: i64,
    pub notes: Option<String>,
    pub location_id: Option<i64>,
    pub condition_label: Option<String>,
    pub lines: Vec<PurchaseLineInput>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedPurchaseLine {
    pub product_id: i64,
    pub unit_costs_grosze: Vec<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedPurchase {
    pub vendor: Option<String>,
    pub purchase_date: String,
    pub order_number: Option<String>,
    pub extra_costs_grosze: i64,
    pub notes: Option<String>,
    pub location_id: Option<i64>,
    pub condition_label: Option<String>,
    pub lines: Vec<ValidatedPurchaseLine>,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum PurchaseValidationError {
    #[error("Data zakupu musi mieć format RRRR-MM-DD")]
    InvalidDate,
    #[error("Dodatkowe koszty nie mogą być ujemne")]
    NegativeExtraCosts,
    #[error("Zakup musi zawierać co najmniej jedną pozycję")]
    EmptyLines,
    #[error("Produkt w pozycji zakupu jest wymagany")]
    ProductRequired,
    #[error("Ilość musi być większa od zera")]
    InvalidQuantity,
    #[error("Ilość nie może przekroczyć 9999")]
    QuantityTooLarge,
    #[error("Koszt sztuki nie może być ujemny")]
    NegativeUnitCost,
    #[error("Podaj jeden koszt dla całej ilości albo osobny koszt każdej sztuki")]
    CostCountMismatch,
    #[error("Magazyn docelowy jest wymagany")]
    LocationRequired,
}

pub fn validate_purchase_input(
    input: &PurchaseInput,
) -> Result<ValidatedPurchase, PurchaseValidationError> {
    let purchase_date = input.purchase_date.trim();
    if !is_iso_date(purchase_date) {
        return Err(PurchaseValidationError::InvalidDate);
    }
    if input.extra_costs_grosze < 0 {
        return Err(PurchaseValidationError::NegativeExtraCosts);
    }
    if input.lines.is_empty() {
        return Err(PurchaseValidationError::EmptyLines);
    }
    let location_id = input.location_id.filter(|id| *id > 0);
    if location_id.is_none() {
        return Err(PurchaseValidationError::LocationRequired);
    }

    let mut lines = Vec::with_capacity(input.lines.len());
    for line in &input.lines {
        if line.product_id <= 0 {
            return Err(PurchaseValidationError::ProductRequired);
        }
        if line.quantity <= 0 {
            return Err(PurchaseValidationError::InvalidQuantity);
        }
        if line.quantity > 9999 {
            return Err(PurchaseValidationError::QuantityTooLarge);
        }
        if line.unit_costs_grosze.is_empty() {
            return Err(PurchaseValidationError::CostCountMismatch);
        }
        if line.unit_costs_grosze.iter().any(|cost| *cost < 0) {
            return Err(PurchaseValidationError::NegativeUnitCost);
        }

        let unit_costs = if line.unit_costs_grosze.len() == 1 {
            vec![line.unit_costs_grosze[0]; line.quantity as usize]
        } else if line.unit_costs_grosze.len() == line.quantity as usize {
            line.unit_costs_grosze.clone()
        } else {
            return Err(PurchaseValidationError::CostCountMismatch);
        };

        lines.push(ValidatedPurchaseLine {
            product_id: line.product_id,
            unit_costs_grosze: unit_costs,
        });
    }

    Ok(ValidatedPurchase {
        vendor: empty_to_none(input.vendor.as_deref()),
        purchase_date: purchase_date.to_string(),
        order_number: empty_to_none(input.order_number.as_deref()),
        extra_costs_grosze: input.extra_costs_grosze,
        notes: empty_to_none(input.notes.as_deref()),
        location_id,
        condition_label: empty_to_none(input.condition_label.as_deref()),
        lines,
    })
}

/// Dzieli `extra` groszy proporcjonalnie do `bases`. Suma wyniku = `extra`.
/// Reszta groszy idzie do największych ułamków, przy remisie do wcześniejszego indeksu.
/// Gdy suma baz = 0, dzieli po równo (reszta od indeksu 0).
pub fn allocate_extra_grosze(bases: &[i64], extra: i64) -> Vec<i64> {
    let n = bases.len();
    if n == 0 || extra <= 0 {
        return vec![0; n];
    }
    let sum: i128 = bases.iter().map(|value| *value as i128).sum();
    if sum == 0 {
        let each = extra / n as i64;
        let mut out = vec![each; n];
        let remainder = (extra - each * n as i64) as usize;
        for slot in out.iter_mut().take(remainder) {
            *slot += 1;
        }
        return out;
    }

    let mut out = vec![0i64; n];
    let mut fractions: Vec<(usize, i128)> = Vec::with_capacity(n);
    let mut allocated: i128 = 0;
    for (index, base) in bases.iter().enumerate() {
        let numer = (extra as i128) * (*base as i128);
        let quote = numer / sum;
        out[index] = quote as i64;
        allocated += quote;
        fractions.push((index, numer % sum));
    }
    let mut left = (extra as i128) - allocated;
    fractions.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    let mut cursor = 0;
    while left > 0 {
        out[fractions[cursor % n].0] += 1;
        left -= 1;
        cursor += 1;
    }
    out
}

fn empty_to_none(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

pub fn is_iso_date(value: &str) -> bool {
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
    fn expands_single_unit_cost_to_quantity() {
        let input = PurchaseInput {
            vendor: Some("Allegro".into()),
            purchase_date: "2024-06-01".into(),
            order_number: None,
            extra_costs_grosze: 500,
            notes: None,
            location_id: Some(1),
            condition_label: Some("Nowy".into()),
            lines: vec![PurchaseLineInput {
                product_id: 1,
                quantity: 3,
                unit_costs_grosze: vec![10_000],
            }],
        };
        let validated = validate_purchase_input(&input).unwrap();
        assert_eq!(validated.lines[0].unit_costs_grosze, vec![10_000, 10_000, 10_000]);
    }

    #[test]
    fn accepts_per_piece_costs() {
        let input = PurchaseInput {
            vendor: None,
            purchase_date: "2024-06-01".into(),
            order_number: None,
            extra_costs_grosze: 0,
            notes: None,
            location_id: Some(1),
            condition_label: None,
            lines: vec![PurchaseLineInput {
                product_id: 2,
                quantity: 2,
                unit_costs_grosze: vec![1_000, 2_000],
            }],
        };
        let validated = validate_purchase_input(&input).unwrap();
        assert_eq!(validated.lines[0].unit_costs_grosze, vec![1_000, 2_000]);
    }

    #[test]
    fn rejects_cost_count_mismatch() {
        let input = PurchaseInput {
            vendor: None,
            purchase_date: "2024-06-01".into(),
            order_number: None,
            extra_costs_grosze: 0,
            notes: None,
            location_id: Some(1),
            condition_label: None,
            lines: vec![PurchaseLineInput {
                product_id: 1,
                quantity: 3,
                unit_costs_grosze: vec![1_000, 2_000],
            }],
        };
        assert_eq!(
            validate_purchase_input(&input),
            Err(PurchaseValidationError::CostCountMismatch)
        );
    }

    #[test]
    fn splits_shipping_by_purchase_value_and_keeps_exact_sum() {
        let shares = allocate_extra_grosze(&[20_000, 20_000, 5_000], 1_500);
        assert_eq!(shares, vec![667, 667, 166]);
        assert_eq!(shares.iter().sum::<i64>(), 1_500);
    }

    #[test]
    fn splits_shipping_equally_when_item_prices_are_zero() {
        let shares = allocate_extra_grosze(&[0, 0, 0], 10);
        assert_eq!(shares, vec![4, 3, 3]);
        assert_eq!(shares.iter().sum::<i64>(), 10);
    }

    #[test]
    fn zero_shipping_allocates_nothing() {
        assert_eq!(allocate_extra_grosze(&[100, 200], 0), vec![0, 0]);
    }
}
