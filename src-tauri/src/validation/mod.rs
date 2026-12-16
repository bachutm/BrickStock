pub mod inventory;
pub mod location;
pub mod product;
pub mod purchase;
pub mod sale;

pub use inventory::{
    validate_inventory_create, validate_inventory_update, InventoryCreateInput,
    InventoryUpdateInput, InventoryValidationError, ValidatedInventoryCreate,
    ValidatedInventoryUpdate,
};
pub use location::{
    validate_location_input, LocationInput, LocationValidationError, ValidatedLocation,
};
pub use product::{validate_product_input, ProductInput, ValidatedProduct, ValidationError};
pub use purchase::{
    validate_purchase_input, PurchaseInput, PurchaseValidationError, ValidatedPurchase,
};
pub use sale::{
    validate_sale_input, CustomerDraft, SaleInput, SaleValidationError, ValidatedSale,
};
