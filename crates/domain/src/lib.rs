//! Reguły pieniężne i numeracji egzemplarzy. Kwoty są w groszach (i64).

mod accounting;
mod instance;

pub use accounting::{
    due_revenue_grosze, iso_year, limit_alert_level, limit_usage_pct, margin_bps,
    min_viable_price_grosze, quarter_of_iso_date, quarterly_limit_grosze, tax_income_grosze,
    tax_revenue_grosze,
};

pub use instance::{format_instance_number, next_instance_number, InstanceNumberError};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ItemStatus {
    InStock,
    Reserved,
    Sold,
    Missing,
}

impl ItemStatus {
    pub fn as_db(self) -> &'static str {
        match self {
            Self::InStock => "IN_STOCK",
            Self::Reserved => "RESERVED",
            Self::Sold => "SOLD",
            Self::Missing => "MISSING",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "IN_STOCK" => Some(Self::InStock),
            "RESERVED" => Some(Self::Reserved),
            "SOLD" => Some(Self::Sold),
            "MISSING" => Some(Self::Missing),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MoneyError {
    Overflow,
}

pub fn counts_toward_stock(status: ItemStatus) -> bool {
    matches!(status, ItemStatus::InStock | ItemStatus::Reserved)
}

/// cena sprzedaży − koszt zakupu − prowizja − wysyłka − opakowanie − inne koszty.
pub fn realized_result(
    sale_price: i64,
    purchase_cost: i64,
    commission: i64,
    shipping: i64,
    packaging: i64,
    other_costs: i64,
) -> Result<i64, MoneyError> {
    sale_price
        .checked_sub(purchase_cost)
        .and_then(|value| value.checked_sub(commission))
        .and_then(|value| value.checked_sub(shipping))
        .and_then(|value| value.checked_sub(packaging))
        .and_then(|value| value.checked_sub(other_costs))
        .ok_or(MoneyError::Overflow)
}

pub fn stock_purchase_value(
    items: impl IntoIterator<Item = (i64, ItemStatus)>,
) -> Result<i64, MoneyError> {
    let mut sum = 0_i64;
    for (cost, status) in items {
        if counts_toward_stock(status) {
            sum = sum.checked_add(cost).ok_or(MoneyError::Overflow)?;
        }
    }
    Ok(sum)
}

pub fn stock_market_value(
    items: impl IntoIterator<Item = (i64, i64, ItemStatus)>,
) -> Result<i64, MoneyError> {
    sum_stock_market(items)
}

/// Różnica wyceny i kosztu. To nie jest zysk ze sprzedaży.
pub fn unrealized_spread(market_value: i64, purchase_value: i64) -> Result<i64, MoneyError> {
    market_value
        .checked_sub(purchase_value)
        .ok_or(MoneyError::Overflow)
}

fn sum_stock_market(
    items: impl IntoIterator<Item = (i64, i64, ItemStatus)>,
) -> Result<i64, MoneyError> {
    let mut sum = 0_i64;
    for (_cost, market, status) in items {
        if counts_toward_stock(status) {
            sum = sum.checked_add(market).ok_or(MoneyError::Overflow)?;
        }
    }
    Ok(sum)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn realized_result_subtracts_every_seller_cost() {
        let result = realized_result(25_000, 10_000, 2_500, 1_000, 200, 300).unwrap();
        assert_eq!(result, 11_000);
    }

    #[test]
    fn realized_result_can_be_a_loss() {
        assert_eq!(realized_result(1_000, 2_000, 0, 0, 0, 0).unwrap(), -1_000);
    }

    #[test]
    fn stock_values_skip_sold_items() {
        let purchase = stock_purchase_value([
            (10_000, ItemStatus::InStock),
            (5_000, ItemStatus::Reserved),
            (99_000, ItemStatus::Sold),
        ])
        .unwrap();
        assert_eq!(purchase, 15_000);

        let market = stock_market_value([
            (10_000, 12_000, ItemStatus::InStock),
            (5_000, 4_000, ItemStatus::Reserved),
            (99_000, 200_000, ItemStatus::Sold),
        ])
        .unwrap();
        assert_eq!(market, 16_000);
        assert_eq!(unrealized_spread(market, purchase).unwrap(), 1_000);
    }

    #[test]
    fn unrealized_spread_is_separate_from_a_zero_sale() {
        assert_eq!(unrealized_spread(15_000, 10_000).unwrap(), 5_000);
        assert_eq!(realized_result(0, 0, 0, 0, 0, 0).unwrap(), 0);
    }

    #[test]
    fn overflow_is_an_error() {
        assert_eq!(
            realized_result(i64::MAX, -1, 0, 0, 0, 0),
            Err(MoneyError::Overflow)
        );
    }
}
