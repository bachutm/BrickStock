INSERT INTO activity_limits (year, min_wage_grosze, multiplier_pct, notes)
SELECT 2026, 480600, 225, '225% minimalnego wynagrodzenia 4806 PLN'
WHERE NOT EXISTS (SELECT 1 FROM activity_limits);
