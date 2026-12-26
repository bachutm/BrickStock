#[derive(Debug, Clone, PartialEq, Eq)]
pub enum InstanceNumberError {
    EmptySku,
    SequenceOverflow,
}

impl std::fmt::Display for InstanceNumberError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::EmptySku => write!(f, "SKU jest puste"),
            Self::SequenceOverflow => {
                write!(f, "Numer egzemplarza przekroczył 9999 dla tego SKU")
            }
        }
    }
}

impl std::error::Error for InstanceNumberError {}

/// Buduje numer `SKU.1`.
pub fn format_instance_number(sku: &str, sequence: u32) -> Result<String, InstanceNumberError> {
    let sku = sku.trim();
    if sku.is_empty() {
        return Err(InstanceNumberError::EmptySku);
    }
    if sequence == 0 || sequence > 9999 {
        return Err(InstanceNumberError::SequenceOverflow);
    }
    Ok(format!("{sku}.{sequence}"))
}

/// Następny wolny numer na podstawie istniejących `SKU.NNN`.
pub fn next_instance_number(
    sku: &str,
    existing: impl IntoIterator<Item = impl AsRef<str>>,
) -> Result<String, InstanceNumberError> {
    let sku = sku.trim();
    if sku.is_empty() {
        return Err(InstanceNumberError::EmptySku);
    }

    let mut max = 0_u32;
    for value in existing {
        if let Some(seq) = parse_sequence(sku, value.as_ref()) {
            max = max.max(seq);
        }
    }

    let next = max.checked_add(1).ok_or(InstanceNumberError::SequenceOverflow)?;
    format_instance_number(sku, next)
}

fn parse_sequence(sku: &str, instance: &str) -> Option<u32> {
    let instance = instance.trim();
    let (left, right) = instance.rsplit_once('.')?;
    if !left.eq_ignore_ascii_case(sku) {
        return None;
    }
    if right.is_empty() || !right.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    right.parse().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn starts_at_1() {
        assert_eq!(next_instance_number("75301", None::<&str>).unwrap(), "75301.1");
    }

    #[test]
    fn increments_max_existing() {
        let existing = ["75301.1", "75301.3", "other.9"];
        assert_eq!(
            next_instance_number("75301", existing).unwrap(),
            "75301.4"
        );
    }

    #[test]
    fn padded_old_numbers_count_as_same_sequence() {
        assert_eq!(
            next_instance_number("75301", ["75301.001"]).unwrap(),
            "75301.2"
        );
    }

    #[test]
    fn supports_figure_sku() {
        assert_eq!(
            next_instance_number("SW0001", ["SW0001.1"]).unwrap(),
            "SW0001.2"
        );
    }

    #[test]
    fn rejects_overflow_past_9999() {
        assert_eq!(
            next_instance_number("75301", ["75301.9999"]),
            Err(InstanceNumberError::SequenceOverflow)
        );
    }
}
