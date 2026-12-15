//! A permanent marker follows a grant title. Legacy listing and buying must
//! prove this mint has no marker. The treasury book owns the recovery ATA.
use super::*;

const SIZE: usize = 144;
const GRANT: usize = 96;
const SALES: usize = 104;
const AGREEMENT: usize = 112;

fn marker(program: &Pubkey, mint: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"starter", mint.as_ref()], program)
}

pub(super) fn ordinary(program: &Pubkey, mint: &Pubkey, account: &AccountInfo) -> ProgramResult {
    require(
        *account.key == marker(program, mint).0
            && account.data_is_empty()
            && account.owner == &system_program::id(),
    )
}

pub(super) fn issue(
    program: &Pubkey,
    book: &Pubkey,
    a: &[AccountInfo],
    club: &Pubkey,
    amount: u64,
) -> ProgramResult {
    // Called only by a funded starter delivery. Receipt, title and payment
    // roll back together if the obligation is stale or the transfer fails.
    let mint = a[15].key;
    let (key, bump) = marker(program, mint);
    require(*a[18].key == key && amount > 0)?;
    allocate(
        program,
        &a[0],
        &a[18],
        &a[5],
        &[b"starter", mint.as_ref(), &[bump]],
        SIZE,
    )?;
    let mut data = a[18].try_borrow_mut_data()?;
    set(&mut data, 0, book);
    set(&mut data, 32, club);
    set(&mut data, 64, mint);
    put(&mut data, GRANT, amount);
    Ok(())
}

fn group(
    program: &Pubkey,
    seat: &AccountInfo,
    book: &Pubkey,
    id: &Pubkey,
    version: u64,
) -> Result<Pubkey, ProgramError> {
    let address = Pubkey::find_program_address(&[b"founder", book.as_ref(), id.as_ref()], program).0;
    let seat_data = seat.try_borrow_data()?;
    require(
        *seat.key == address
            && seat.owner == program
            && seat_data.len() == 144
            && key(&seat_data, 0) == *book
            && key(&seat_data, 32) == *id
            && num(&seat_data, 120) == version
            && seat_data[128] == 1,
    )?;
    Ok(key(&seat_data, 64))
}

// Current, independent founder clubs only. The league also checks live
// control, bans and locked wages before it signs the exact transaction.
#[inline(never)]
pub(super) fn settle(
    program: &Pubkey,
    a: &[AccountInfo],
    x: &[u8],
    seller: &[u8],
    buyer: &[u8],
    now: u64,
) -> Result<u64, ProgramError> {
    let mint = key(x, 16);
    let price = num(x, 8);
    let grant = num(x, 72);
    let deadline = num(x, 80);
    let agreement = key(x, 88);
    let marker_account = &a[11];
    require(
        *marker_account.key == marker(program, &mint).0
            && marker_account.owner == program
            && a[12].is_signer
            && *a[12].key == key(seller, OWNER)
            && num(seller, PRICE) == 0
            && price > 0
            && now < deadline
            && deadline <= num(x, 64).checked_add(120).ok_or(BAD)?
            && agreement != Pubkey::default(),
    )?;
    for field in [OWNER, GUARDIAN, MANAGER, COACH] {
        let wallet = key(seller, field);
        if wallet != Pubkey::default() {
            require([OWNER, GUARDIAN, MANAGER, COACH]
                .iter()
                .all(|offset| wallet != key(buyer, *offset)))?;
        }
    }
    let mut data = marker_account.try_borrow_mut_data()?;
    require(
        data.len() == SIZE
            && key(&data, 32) == key(seller, ID)
            && key(&data, 64) == mint
            && num(&data, GRANT) == grant
            && key(&data, AGREEMENT) != agreement,
    )?;
    let book = key(&data, 0);
    let id = key(buyer, ID);
    let from = group(program, &a[14], &book, &key(seller, ID), num(x, 120))?;
    let to = group(program, &a[15], &book, &id, num(x, 128))?;
    require(from != to)?;
    let bb = key(seller, BB);
    check_token(&a[7], a[0].key, &bb)?;
    check_token(&a[13], &book, &bb)?;
    let recovered = price.min(grant);
    let count = num(&data, SALES).checked_add(1).ok_or(BAD)?;
    set(&mut data, 32, &id);
    put(&mut data, GRANT, 0);
    put(&mut data, SALES, count);
    set(&mut data, AGREEMENT, &agreement);
    Ok(recovered)
}
