use crate::commands::CommandError;
use crate::db::{purchases::PurchaseDetail, receipts::ReceiptInput, Database};
use crate::services::receipts;
use tauri::State;

#[tauri::command]
pub fn create_receipt(
    db: State<'_, Database>,
    input: ReceiptInput,
) -> Result<PurchaseDetail, CommandError> {
    Ok(receipts::create_receipt(&db, input)?)
}
