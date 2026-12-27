//! Działalność nierejestrowana (PL): przychód należny, limit kwartalny, dochód.
//! Kwoty w groszach (i64). Bez float.

use super::MoneyError;

/// Limit kwartalny = min. wynagrodzenie × multiplier_pct / 100.
/// 2026: 4806,00 zł × 225% = 10 813,50 zł.
pub fn quarterly_limit_grosze(
    min_wage_grosze: i64,
    multiplier_pct: i64,
) -> Result<i64, MoneyError> {
    if min_wage_grosze < 0 || multiplier_pct < 0 {
        return Err(MoneyError::Overflow);
    }
    min_wage_grosze
        .checked_mul(multiplier_pct)
        .and_then(|value| value.checked_div(100))
        .ok_or(MoneyError::Overflow)
}

/// Kwartał 1–4 z daty ISO `YYYY-MM-DD`.
pub fn quarter_of_iso_date(iso_date: &str) -> Option<u8> {
    let month: u8 = iso_date.get(5..7)?.parse().ok()?;
    if !(1..=12).contains(&month) {
        return None;
    }
    Some((month - 1) / 3 + 1)
}

pub fn iso_year(iso_date: &str) -> Option<i32> {
    iso_date.get(0..4)?.parse().ok()
}

/// Przychód należny (limit DN): cena + dostawa od kupującego − rabat. Anulowanie = 0.
pub fn due_revenue_grosze(
    sale_price: i64,
    shipping_charged: i64,
    discount: i64,
    cancelled: bool,
) -> Result<i64, MoneyError> {
    if cancelled {
        return Ok(0);
    }
    sale_price
        .checked_add(shipping_charged)
        .and_then(|value| value.checked_sub(discount))
        .ok_or(MoneyError::Overflow)
}

/// Przychód podatkowy: nie musi równać się należnemu (np. bez opłaty wysyłkowej).
pub fn tax_revenue_grosze(
    sale_price: i64,
    discount: i64,
    cancelled: bool,
) -> Result<i64, MoneyError> {
    if cancelled {
        return Ok(0);
    }
    sale_price.checked_sub(discount).ok_or(MoneyError::Overflow)
}

pub fn tax_income_grosze(tax_revenue: i64, tax_costs: i64) -> Result<i64, MoneyError> {
    tax_revenue.checked_sub(tax_costs).ok_or(MoneyError::Overflow)
}

/// Procent wykorzystania limitu, zaokrąglenie w dół.
pub fn limit_usage_pct(due_revenue: i64, limit: i64) -> i64 {
    if limit <= 0 {
        return 0;
    }
    due_revenue.saturating_mul(100).saturating_div(limit)
}

/// Najwyższy próg alertu osiągnięty: 50, 75, 90, 100.
pub fn limit_alert_level(usage_pct: i64) -> Option<i64> {
    if usage_pct >= 100 {
        Some(100)
    } else if usage_pct >= 90 {
        Some(90)
    } else if usage_pct >= 75 {
        Some(75)
    } else if usage_pct >= 50 {
        Some(50)
    } else {
        None
    }
}

/// Marża % = (cena − koszt) / cena × 100, w punktach bazowych (1% = 100).
pub fn margin_bps(sale_price: i64, cost: i64) -> Option<i64> {
    if sale_price <= 0 {
        return None;
    }
    sale_price
        .checked_sub(cost)
        .and_then(|spread| spread.checked_mul(10_000))
        .map(|num| num / sale_price)
}

/// Min. cena opłacalności = suma kosztów (grosze).
pub fn min_viable_price_grosze(costs: &[i64]) -> Result<i64, MoneyError> {
    let mut sum = 0i64;
    for cost in costs {
        sum = sum.checked_add(*cost).ok_or(MoneyError::Overflow)?;
    }
    Ok(sum)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn limit_2026_is_10813_50() {
        assert_eq!(quarterly_limit_grosze(480_600, 225).unwrap(), 1_081_350);
    }

    #[test]
    fn quarters_from_iso() {
        assert_eq!(quarter_of_iso_date("2026-01-15"), Some(1));
        assert_eq!(quarter_of_iso_date("2026-04-01"), Some(2));
        assert_eq!(quarter_of_iso_date("2026-09-30"), Some(3));
        assert_eq!(quarter_of_iso_date("2026-12-31"), Some(4));
        assert_eq!(quarter_of_iso_date("bad"), None);
    }

    #[test]
    fn due_vs_tax_vs_cash_are_distinct() {
        let due = due_revenue_grosze(10_000, 2_000, 500, false).unwrap();
        let tax = tax_revenue_grosze(10_000, 500, false).unwrap();
        let cash = 8_000i64;
        assert_eq!(due, 11_500);
        assert_eq!(tax, 9_500);
        assert_ne!(due, tax);
        assert_ne!(tax, cash);
        assert_eq!(due_revenue_grosze(10_000, 2_000, 0, true).unwrap(), 0);
    }

    #[test]
    fn income_and_alerts() {
        assert_eq!(tax_income_grosze(20_000, 7_000).unwrap(), 13_000);
        assert_eq!(limit_usage_pct(540_675, 1_081_350), 50);
        assert_eq!(limit_alert_level(50), Some(50));
        assert_eq!(limit_alert_level(89), Some(75));
        assert_eq!(limit_alert_level(100), Some(100));
        assert_eq!(limit_alert_level(12), None);
    }

    #[test]
    fn margin_and_floor_price() {
        assert_eq!(margin_bps(20_000, 15_000), Some(2_500));
        assert_eq!(margin_bps(10_000, 0), Some(10_000));
        assert_eq!(min_viable_price_grosze(&[10_000, 1_000, 500]).unwrap(), 11_500);
    }
}
