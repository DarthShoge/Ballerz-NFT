//! Separate PDA domains for funded pools and single-use obligation references.
//! The deployment manifest pins mint, cluster, operator and the three ordered trustees.
use super::*;

const SIZE: usize = 192;
const OPENING: usize = 128;
const IN: usize = 136;
const OUT: usize = 144;
const RESERVED: usize = 152;
const ACCRUED: usize = 160;
const PAID: usize = 168;
const UNIT: usize = 176;
const SOURCE: usize = 184;
const USE: usize = 185;
const RECORD: usize = 112;

fn plus(d: &mut [u8], off: usize, n: u64) -> ProgramResult {
    let v = num(d, off).checked_add(n).ok_or(BAD)?;
    put(d, off, v);
    Ok(())
}
fn minus(d: &mut [u8], off: usize, n: u64) -> ProgramResult {
    let v = num(d, off).checked_sub(n).ok_or(BAD)?;
    put(d, off, v);
    Ok(())
}
fn available(d: &[u8]) -> Result<u64, ProgramError> {
    let mut v = num(d, OPENING).checked_add(num(d, IN)).ok_or(BAD)?;
    for i in [OUT, RESERVED, ACCRUED, PAID] {
        v = v.checked_sub(num(d, i)).ok_or(BAD)?;
    }
    Ok(v)
}
fn pool(program: &Pubkey, book: &Pubkey, id: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"budget", book.as_ref(), id.as_ref()], program)
}

// Accounts: operator, three trustees, BB, system, SPL, pool, vault.
// Open adds funder, funder ATA and permanent mint binding. Other commands add a record, then destination(s).
pub(super) fn run(program: &Pubkey, a: &[AccountInfo], x: &[u8]) -> ProgramResult {
    require(
        x.len() >= 74 && a.len() >= 10 && *a[5].key == system_program::id() && *a[6].key == TOKEN,
    )?;
    let op = x[0];
    let env = &x[1..2];
    let operator = &a[0];
    let bb = &a[4];
    let account = &a[7];
    let vault = &a[8];
    require(operator.is_signer && x[1] <= 1 && bb.owner == &TOKEN)?;
    require(
        a[1].key < a[2].key && a[2].key < a[3].key && a[1..4].iter().all(|k| k.key != operator.key),
    )?;
    if op == 128 || op == 129 {
        require(a[1..4].iter().filter(|k| k.is_signer).count() >= 2)?;
        for k in &a[1..4] {
            valid_wallet(k.key, operator.key)?;
        }
    }
    let book = Pubkey::find_program_address(
        &[
            b"book",
            env,
            operator.key.as_ref(),
            a[1].key.as_ref(),
            a[2].key.as_ref(),
            a[3].key.as_ref(),
            bb.key.as_ref(),
        ],
        program,
    )
    .0;
    if op >= 133 {
        return founder::change(program, &book, a, x);
    }
    let id = key(x, 2);
    let reference = key(x, 34);
    let amount = num(x, 66);
    let (address, bump) = pool(program, &book, &id);
    require(account.key == &address && id != Pubkey::default() && amount > 0)?;
    check_token(vault, &address, bb.key)?;
    let seeds: &[&[u8]] = &[b"budget", book.as_ref(), id.as_ref(), &[bump]];
    if op == 128 {
        require(
            x.len() == 148 && a.len() == 12 && reference == Pubkey::default() && a[9].is_signer,
        )?;
        let mint = bb.try_borrow_data()?;
        require(
            mint.len() == 82
                && mint[44] == 0
                && mint[45] == 1
                && mint[..4] == [0; 4]
                && mint[46..50] == [0; 4],
        )?;
        let source = x[74];
        let purpose = x[75];
        let unit = num(x, 76);
        let payee = key(x, 84);
        let club = key(x, 116);
        require(
            source <= 2
                && purpose <= 8
                && unit > 0
                && unit <= amount
                && amount % unit == 0
                && club != Pubkey::default()
                && payee != address
                && payee != Pubkey::default(),
        )?;
        // Sponsor money is exclusively for presentation services. Rewards pay only a club vault.
        require(source != 2 || purpose == 3)?;
        if purpose >= 5 {
            require(
                source != 2
                    && match purpose {
                        5 => matches!(unit, 200000 | 250000 | 1000000),
                        6 => unit <= 5000000,
                        7 => unit == 5000,
                        8 => unit == 10000,
                        _ => false,
                    },
            )?;
        }
        if purpose == 0 || purpose == 4 {
            let owner = Pubkey::find_program_address(
                &[b"club", operator.key.as_ref(), club.as_ref()],
                program,
            )
            .0;
            require(payee == owner && (purpose != 0 || unit == 8000))?;
        }
        // Same trustee set cannot relabel this mint, even with a different settlement worker.
        let binding = &a[11];
        let (lock, nonce) = Pubkey::find_program_address(
            &[
                b"currency",
                a[1].key.as_ref(),
                a[2].key.as_ref(),
                a[3].key.as_ref(),
                bb.key.as_ref(),
            ],
            program,
        );
        require(*binding.key == lock)?;
        if binding.data_is_empty() {
            allocate(
                program,
                operator,
                binding,
                &a[5],
                &[
                    b"currency",
                    a[1].key.as_ref(),
                    a[2].key.as_ref(),
                    a[3].key.as_ref(),
                    bb.key.as_ref(),
                    &[nonce],
                ],
                32,
            )?;
            set(&mut binding.try_borrow_mut_data()?, 0, &book);
        } else {
            require(
                binding.owner == program
                    && binding.data_len() == 32
                    && key(&binding.try_borrow_data()?, 0) == book,
            )?;
        }
        allocate(program, operator, account, &a[5], seeds, SIZE)?;
        let mut d = account.try_borrow_mut_data()?;
        set(&mut d, 0, &book);
        set(&mut d, 32, &id);
        set(&mut d, 64, &payee);
        set(&mut d, 96, &club);
        put(&mut d, OPENING, amount);
        put(&mut d, UNIT, unit);
        d[SOURCE] = source;
        d[USE] = purpose;
        drop(d);
        drop(mint);
        return move_tokens(&a[10], vault, &a[9], bb.key, &address, amount, &[]);
    }
    require(reference != Pubkey::default() && account.owner == program)?;
    let mut d = account.try_borrow_mut_data()?;
    require(d.len() == SIZE && key(&d, 0) == book && key(&d, 32) == id)?;
    if d[USE] >= 5 {
        require(op != 129)?;
        founder::debit(program, &book, a, x, &d)?;
    } else {
        require(x.len() == 74)?;
    }
    let extra = if op == 132 && d[USE] == 5 {
        8
    } else if d[USE] >= 5 {
        3
    } else {
        0
    };
    let receipt = &a[9];
    let (record, b) =
        Pubkey::find_program_address(&[b"obligation", book.as_ref(), reference.as_ref()], program);
    require(receipt.key == &record)?;
    if op == 129 || op == 130 {
        require(amount <= available(&d)? && amount % num(&d, UNIT) == 0)?;
        allocate(
            program,
            operator,
            receipt,
            &a[5],
            &[b"obligation", book.as_ref(), reference.as_ref(), &[b]],
            RECORD,
        )?;
        let mut r = receipt.try_borrow_mut_data()?;
        set(&mut r, 0, &address);
        set(&mut r, 32, &reference);
        put(&mut r, 96, amount);
        r[104] = op;
        if op == 130 {
            require(a.len() == 10 + extra && amount == num(&d, UNIT))?;
            set(&mut r, 64, &key(&d, 64));
            return plus(&mut d, RESERVED, amount);
        }
        require(a.len() == 12 && a[10].owner == program && a[10].key != account.key)?;
        let mut dest = a[10].try_borrow_mut_data()?;
        require(
            dest.len() == SIZE
                && key(&dest, 0) == book
                && pool(program, &book, &key(&dest, 32)).0 == *a[10].key
                && dest[USE] < 5
                && d[SOURCE] == dest[SOURCE]
                && amount % num(&dest, UNIT) == 0,
        )?;
        set(&mut r, 64, a[10].key);
        plus(&mut d, OUT, amount)?;
        plus(&mut dest, IN, amount)?;
        available(&dest)?;
        drop(d);
        drop(dest);
        return move_tokens(vault, &a[11], account, bb.key, a[10].key, amount, seeds);
    }
    require(receipt.owner == program)?;
    let mut r = receipt.try_borrow_mut_data()?;
    require(
        r.len() == RECORD
            && key(&r, 0) == address
            && key(&r, 32) == reference
            && key(&r, 64) == key(&d, 64)
            && num(&r, 96) == amount,
    )?;
    if op == 131 {
        require(a.len() == 10 + extra && r[104] == 130)?;
        r[104] = 131;
        minus(&mut d, RESERVED, amount)?;
        return plus(&mut d, ACCRUED, amount);
    }
    require(op == 132 && a.len() == 11 + extra && r[104] == 131)?;
    r[104] = 132;
    minus(&mut d, ACCRUED, amount)?;
    plus(&mut d, PAID, amount)?;
    let payee = key(&d, 64);
    drop(d);
    move_tokens(vault, &a[10], account, bb.key, &payee, amount, seeds)
}
