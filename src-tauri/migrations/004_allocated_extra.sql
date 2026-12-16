-- Udział dostawy na egzemplarzu. Stare wiersze dostają 0. Ceny zakupu bez zmian.

ALTER TABLE inventory_items
    ADD COLUMN allocated_extra_grosze INTEGER NOT NULL DEFAULT 0
        CHECK (allocated_extra_grosze >= 0);

ALTER TABLE purchase_items
    ADD COLUMN allocated_extra_grosze INTEGER NOT NULL DEFAULT 0
        CHECK (allocated_extra_grosze >= 0);
