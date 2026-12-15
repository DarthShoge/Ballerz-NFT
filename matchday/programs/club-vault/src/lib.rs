//! Isolated club custody pilot. The league attests registry checks and sponsors rent.
#![allow(unexpected_cfgs, deprecated)]
use solana_program::{
    account_info::AccountInfo,
    clock::Clock,
    entrypoint,
    entrypoint::ProgramResult,
    instruction::{AccountMeta, Instruction},
    program::{invoke, invoke_signed},
    program_error::ProgramError,
    pubkey,
    pubkey::Pubkey,
    rent::Rent,
    system_instruction, system_program,
    sysvar::Sysvar,
};
mod budget;
mod founder;
mod resale;
entrypoint!(process);
const TOKEN: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA: Pubkey = pubkey!("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const DAY: u64 = 86400;
const BAD: ProgramError = ProgramError::InvalidArgument;
fn require(v: bool) -> ProgramResult {
    if v {
        Ok(())
    } else {
        Err(BAD)
    }
}
fn num(d: &[u8], i: usize) -> u64 {
    u64::from_le_bytes(d[i..i + 8].try_into().unwrap())
}
fn key(d: &[u8], i: usize) -> Pubkey {
    Pubkey::new_from_array(d[i..i + 32].try_into().unwrap())
}
fn put(d: &mut [u8], i: usize, v: u64) {
    d[i..i + 8].copy_from_slice(&v.to_le_bytes());
}
fn set(d: &mut [u8], i: usize, k: &Pubkey) {
    d[i..i + 32].copy_from_slice(k.as_ref());
}
fn allocate<'a>(
    program: &Pubkey,
    payer: &AccountInfo<'a>,
    account: &AccountInfo<'a>,
    system: &AccountInfo<'a>,
    seeds: &[&[u8]],
    len: usize,
) -> ProgramResult {
    require(
        *system.key == system_program::id()
            && payer.is_signer
            && account.data_is_empty()
            && account.owner == system.key,
    )?;
    let rent = Rent::get()?
        .minimum_balance(len)
        .saturating_sub(account.lamports());
    if rent > 0 {
        invoke(
            &system_instruction::transfer(payer.key, account.key, rent),
            &[payer.clone(), account.clone(), system.clone()],
        )?;
    }
    invoke_signed(
        &system_instruction::allocate(account.key, len as u64),
        &[account.clone(), system.clone()],
        &[seeds],
    )?;
    invoke_signed(
        &system_instruction::assign(account.key, program),
        &[account.clone(), system.clone()],
        &[seeds],
    )
}
fn ata(wallet: &Pubkey, mint: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[wallet.as_ref(), TOKEN.as_ref(), mint.as_ref()], &ATA).0
}
fn check_token(a: &AccountInfo, owner: &Pubkey, mint: &Pubkey) -> ProgramResult {
    require(*a.owner == TOKEN && *a.key == ata(owner, mint))?;
    let d = a.try_borrow_data()?;
    require(d.len() == 165 && key(&d, 0) == *mint && key(&d, 32) == *owner && d[108] == 1)
}
fn move_tokens<'a>(
    src: &AccountInfo<'a>,
    dst: &AccountInfo<'a>,
    auth: &AccountInfo<'a>,
    mint: &Pubkey,
    recipient: &Pubkey,
    value: u64,
    seeds: &[&[u8]],
) -> ProgramResult {
    require(src.key != dst.key && value > 0)?;
    check_token(src, auth.key, mint)?;
    check_token(dst, recipient, mint)?;
    let mut data = vec![3];
    data.extend(value.to_le_bytes());
    let ix = Instruction {
        program_id: TOKEN,
        accounts: vec![
            AccountMeta::new(*src.key, false),
            AccountMeta::new(*dst.key, false),
            AccountMeta::new_readonly(*auth.key, true),
        ],
        data,
    };
    let sig = [seeds];
    invoke_signed(
        &ix,
        &[src.clone(), dst.clone(), auth.clone()],
        if seeds.is_empty() { &[] } else { &sig },
    )
}
const LEN: usize = 408;
const RESERVED: usize = 384;
const COMMITTED: usize = 392;
const ARREARS: usize = 400;

fn free(d: &[u8], balance: u64) -> Result<u64, ProgramError> {
    require(num(d, ARREARS) == 0)?;
    balance
        .checked_sub(num(d, RESERVED))
        .and_then(|n| n.checked_sub(num(d, COMMITTED)))
        .ok_or(BAD)
}
const REV: usize = 0;
const DUE: usize = 8;
const PRICE: usize = 16;
const EXPIRY: usize = 24;
const LEAGUE: usize = 32;
const ID: usize = 64;
const BB: usize = 96;
const HANDLE: usize = 128;
const META: usize = 160;
const OWNER: usize = 192;
const GUARDIAN: usize = 224;
const NEXT: usize = 256;
const TITLE: usize = 288;
const MANAGER: usize = 320;
const COACH: usize = 352;

fn cancel(d: &mut [u8]) {
    put(d, PRICE, 0);
    put(d, EXPIRY, 0);
    set(d, TITLE, &Pubkey::default());
}
fn valid_wallet(k: &Pubkey, league: &Pubkey) -> ProgramResult {
    require(k != league && *k != Pubkey::default())?;
    #[cfg(target_os = "solana")]
    {
        let mut result = 0u8;
        // SAFETY: curve 0 takes the 32-byte Edwards encoding and a writable
        // result byte. Both live across the synchronous validator syscall.
        let status = unsafe {
            solana_program::syscalls::sol_curve_validate_point(0, k.as_ref().as_ptr(), &mut result)
        };
        require(status == 0)
    }
    #[cfg(not(target_os = "solana"))]
    require(k.is_on_curve())
}
fn rotate(d: &mut [u8], k: &Pubkey) -> ProgramResult {
    valid_wallet(k, &key(d, LEAGUE))?;
    require(*k != key(d, OWNER) && *k != key(d, GUARDIAN))?;
    for off in [GUARDIAN, MANAGER, COACH, NEXT] {
        set(d, off, &Pubkey::default());
    }
    set(d, OWNER, k);
    put(d, DUE, 0);
    cancel(d);
    Ok(())
}
// Handle claims cannot be transferred independently. The league validates canonical text.
fn claim<'a>(program: &Pubkey, a: &[AccountInfo<'a>], name: &Pubkey, now: u64) -> ProgramResult {
    let league = a[1].key;
    let (addr, bump) =
        Pubkey::find_program_address(&[b"name", league.as_ref(), name.as_ref()], program);
    let dest = &a[5];
    require(*name != Pubkey::default() && *dest.key == addr)?;
    if dest.data_is_empty() {
        allocate(
            program,
            &a[1],
            dest,
            &a[3],
            &[b"name", league.as_ref(), name.as_ref(), &[bump]],
            40,
        )?;
    } else {
        let data = dest.try_borrow_data()?;
        require(
            dest.owner == program
                && data.len() == 40
                && num(&data, 32) > 0
                && num(&data, 32) <= now,
        )?;
    }
    let mut data = dest.try_borrow_mut_data()?;
    set(&mut data, 0, a[0].key);
    put(&mut data, 32, 0);
    Ok(())
}

fn process(program: &Pubkey, a: &[AccountInfo], input: &[u8]) -> ProgramResult {
    if matches!(input.first(), Some(128..=135)) {
        return budget::run(program, a, input);
    }
    require(
        input.len() >= 9 && a.len() >= 5 && *a[3].key == system_program::id() && *a[4].key == TOKEN,
    )?;
    let club = &a[0];
    let sponsor = &a[1];
    let actor = &a[2];
    let league = sponsor.key;
    require(sponsor.is_signer && actor.is_signer && (actor.key != league || input[0] == 13))?;
    let op = input[0];
    let rev = num(input, 1);
    let x = &input[9..];
    let now = u64::try_from(Clock::get()?.unix_timestamp).map_err(|_| BAD)?;
    if op == 0 {
        require(a.len() == 7 && rev == 0 && x.len() == 96)?;
        valid_wallet(actor.key, league)?;
        let id = key(x, 0);
        let handle = key(x, 32);
        let meta = key(x, 64);
        let (addr, bump) =
            Pubkey::find_program_address(&[b"club", league.as_ref(), id.as_ref()], program);
        require(
            *club.key == addr
                && id != Pubkey::default()
                && meta != Pubkey::default()
                && *a[6].owner == TOKEN,
        )?;
        {
            let bb = a[6].try_borrow_data()?;
            require(bb.len() == 82 && bb[44] == 0 && bb[45] == 1)?;
        }
        allocate(
            program,
            sponsor,
            club,
            &a[3],
            &[b"club", league.as_ref(), id.as_ref(), &[bump]],
            LEN,
        )?;
        claim(program, a, &handle, now)?;
        let mut d = club.try_borrow_mut_data()?;
        for (off, k) in [
            (ID, id),
            (HANDLE, handle),
            (META, meta),
            (LEAGUE, *league),
            (BB, *a[6].key),
            (OWNER, *actor.key),
        ] {
            set(&mut d, off, &k);
        }
        put(&mut d, REV, 1);
        return Ok(());
    }
    let mut d = club.try_borrow_mut_data()?;
    require(
        club.owner == program
            && d.len() == LEN
            && key(&d, LEAGUE) == *league
            && rev == num(&d, REV),
    )?;
    let id = key(&d, ID);
    let (addr, bump) =
        Pubkey::find_program_address(&[b"club", league.as_ref(), id.as_ref()], program);
    require(*club.key == addr)?;
    let due = num(&d, DUE);
    let owner = key(&d, OWNER);
    let guardian = key(&d, GUARDIAN);
    require((due > 0) == matches!(op, 4 | 5))?;
    let who = match op {
        3 => guardian,
        5 => key(&d, NEXT),
        8 | 15 => *actor.key,
        13 => *league,
        _ => owner,
    };
    require(*actor.key == who)?;
    match op {
        1 => {
            require(x.len() == 64 && a.len() == 7 && key(x, 32) != Pubkey::default())?;
            let old = key(&d, HANDLE);
            let handle = key(x, 0);
            let registered =
                Pubkey::find_program_address(&[b"name", league.as_ref(), old.as_ref()], program).0;
            require(*a[6].key == registered && a[6].owner == program)?;
            if old != handle {
                claim(program, a, &handle, now)?;
                let mut released = a[6].try_borrow_mut_data()?;
                require(
                    released.len() == 40 && key(&released, 0) == addr && num(&released, 32) == 0,
                )?;
                put(&mut released, 32, now + 7 * DAY);
            } else {
                require(*a[5].key == registered)?;
            }
            set(&mut d, HANDLE, &handle);
            set(&mut d, META, &key(x, 32));
        }
        2 | 9 | 10 => {
            require(a.len() == 5 && x.len() == 32)?;
            let k = key(x, 0);
            let field = match op {
                2 => GUARDIAN,
                9 => MANAGER,
                _ => COACH,
            };
            if k != Pubkey::default() {
                valid_wallet(&k, league)?;
                for off in [OWNER, GUARDIAN, MANAGER, COACH] {
                    require(off == field || k != key(&d, off))?;
                }
            }
            set(&mut d, field, &k);
        }
        3 => {
            require(x.len() == 32 && a.len() == 5 && guardian != Pubkey::default())?;
            let k = key(x, 0);
            valid_wallet(&k, league)?;
            require(k != guardian && k != owner)?;
            put(&mut d, DUE, now + 3 * DAY);
            set(&mut d, NEXT, &k);
            cancel(&mut d);
        }
        4 => {
            require(x.is_empty() && a.len() == 5)?;
            put(&mut d, DUE, 0);
            set(&mut d, NEXT, &Pubkey::default());
            set(&mut d, GUARDIAN, &Pubkey::default());
        }
        5 => {
            require(x.is_empty() && a.len() == 5 && now >= due)?;
            rotate(&mut d, actor.key)?;
        }
        6 => {
            require(x.is_empty() && a.len() == 6 && a[5].is_signer)?;
            rotate(&mut d, a[5].key)?;
        }
        7 => {
            require(
                a.len() == 8 && x.len() == 16 && *a[5].owner == TOKEN && *a[5].key != key(&d, BB),
            )?;
            resale::ordinary(program, a[5].key, &a[7])?;
            let mint = a[5].try_borrow_data()?;
            require(
                mint.len() == 82
                    && mint[0..4] == [0; 4]
                    && num(&mint, 36) == 1
                    && mint[44] == 0
                    && mint[45] == 1
                    && mint[46..50] == [0; 4],
            )?;
            check_token(&a[6], club.key, a[5].key)?;
            require(
                num(&a[6].try_borrow_data()?, 64) == 1
                    && num(x, 0) > 0
                    && num(x, 8) > now
                    && num(x, 8) <= now + 7 * DAY,
            )?;
            set(&mut d, TITLE, a[5].key);
            put(&mut d, PRICE, num(x, 0));
            put(&mut d, EXPIRY, num(x, 8));
        }
        8 | 15 => {
            if op == 8 {
                require(
                    a.len() == 12
                        && x.len() == 72
                        && now < num(&d, EXPIRY)
                        && num(x, 8) == num(&d, PRICE)
                        && key(x, 16) == key(&d, TITLE),
                )?;
                resale::ordinary(program, &key(x, 16), &a[11])?;
            } else {
                require(a.len() == 16 && x.len() == 136)?;
            }
            let buyer = &a[5];
            let bb = key(&d, BB);
            require(buyer.key != club.key && buyer.owner == program && *actor.key != owner)?;
            let mut b = buyer.try_borrow_mut_data()?;
            require(
                b.len() == LEN
                    && key(&b, LEAGUE) == *league
                    && key(&b, BB) == bb
                    && key(&b, OWNER) == *actor.key
                    && num(&b, DUE) == 0
                    && num(&b, REV) == num(x, 0),
            )?;
            let bid = key(&b, ID);
            let (dest, bump2) =
                Pubkey::find_program_address(&[b"club", league.as_ref(), bid.as_ref()], program);
            require(dest == *buyer.key)?;
            put(&mut b, REV, num(x, 0).checked_add(1).ok_or(BAD)?);
            let title = key(x, 16);
            let price = num(x, 8);
            let recovered = if op == 15 {
                resale::settle(program, a, x, &d, &b, now)?
            } else {
                0
            };
            // The league attests the locked annual rate and wage-year boundary.
            // Bind the maximum to the owner's quote, even if settlement is delayed.
            let annual = num(x, 48);
            let end = num(x, 56);
            let quoted = num(x, 64);
            require(
                (3000..=40000).contains(&annual)
                    && quoted <= now
                    && now < end
                    && now - quoted <= 120
                    && end - quoted <= 52 * DAY,
            )?;
            let wages = (annual * (end - quoted)).div_ceil(52 * DAY);
            check_token(&a[6], buyer.key, &bb)?;
            require(
                free(&b, num(&a[6].try_borrow_data()?, 64))?
                    >= price.checked_add(wages).ok_or(BAD)?,
            )?;
            let total = num(&b, RESERVED).checked_add(wages).ok_or(BAD)?;
            put(&mut b, RESERVED, total);
            let revision = &x[..8];
            let (hold, nonce) =
                Pubkey::find_program_address(&[b"wage", buyer.key.as_ref(), revision], program);
            require(*a[10].key == hold)?;
            allocate(
                program,
                sponsor,
                &a[10],
                &a[3],
                &[b"wage", buyer.key.as_ref(), revision, &[nonce]],
                136,
            )?;
            {
                let mut receipt = a[10].try_borrow_mut_data()?;
                set(&mut receipt, 0, buyer.key);
                set(&mut receipt, 32, &title);
                put(&mut receipt, 64, wages);
                put(&mut receipt, 72, now);
                put(&mut receipt, 80, end);
                put(&mut receipt, 88, annual);
                set(&mut receipt, 104, club.key);
            }
            cancel(&mut d);
            put(&mut d, REV, rev.checked_add(1).ok_or(BAD)?);
            drop(d);
            drop(b);
            let seeds: &[&[u8]] = &[b"club", league.as_ref(), bid.as_ref(), &[bump2]];
            if recovered > 0 {
                let book = key(&a[11].try_borrow_data()?, 0);
                move_tokens(&a[6], &a[13], buyer, &bb, &book, recovered, seeds)?;
            }
            if price > recovered {
                move_tokens(&a[6], &a[7], buyer, &bb, club.key, price - recovered, seeds)?;
            }
            return move_tokens(
                &a[8],
                &a[9],
                club,
                &title,
                buyer.key,
                1,
                &[b"club", league.as_ref(), id.as_ref(), &[bump]],
            );
        }
        12 => {
            require(a.len() == 7 && x.len() == 24)?;
            let bb = key(&d, BB);
            check_token(&a[5], club.key, &bb)?;
            let balance = num(&a[5].try_borrow_data()?, 64);
            let amount = num(x, 0);
            require(
                balance == num(x, 8)
                    && amount <= free(&d, balance)?
                    && now < num(x, 16)
                    && num(x, 16) - now <= 120,
            )?;
            put(&mut d, REV, rev.checked_add(1).ok_or(BAD)?);
            drop(d);
            return move_tokens(
                &a[5],
                &a[6],
                club,
                &bb,
                &owner,
                amount,
                &[b"club", league.as_ref(), id.as_ref(), &[bump]],
            );
        }
        13 => {
            // League-only reconciliation. This cannot move BB or release a player reserve.
            require(a.len() == 5 && x.len() == 16)?;
            put(&mut d, COMMITTED, num(x, 0));
            put(&mut d, ARREARS, num(x, 8));
        }
        14 => {
            require(a.len() == 9 && x.len() == 16)?;
            let hold =
                Pubkey::find_program_address(&[b"wage", club.key.as_ref(), &x[..8]], program).0;
            require(*a[5].key == hold && a[5].owner == program)?;
            let mut receipt = a[5].try_borrow_mut_data()?;
            require(
                receipt.len() == 136 && key(&receipt, 0) == *club.key && num(&receipt, 96) == 0,
            )?;
            if now < num(&receipt, 80) {
                check_token(&a[8], club.key, &key(&receipt, 32))?;
                require(num(&a[8].try_borrow_data()?, 64) == 0)?;
            }
            let wages = num(&receipt, 64);
            let earned = num(x, 8);
            require(earned <= wages)?;
            let total = num(&d, RESERVED).checked_sub(wages).ok_or(BAD)?;
            put(&mut d, RESERVED, total);
            put(&mut receipt, 96, earned + 1);
            if earned > 0 {
                let bb = key(&d, BB);
                put(&mut d, REV, rev.checked_add(1).ok_or(BAD)?);
                drop(d);
                return move_tokens(
                    &a[6],
                    &a[7],
                    club,
                    &bb,
                    league,
                    earned,
                    &[b"club", league.as_ref(), id.as_ref(), &[bump]],
                );
            }
        }
        11 => {
            require(x.is_empty() && a.len() == 5)?;
            cancel(&mut d);
        }
        _ => return Err(BAD),
    }
    put(&mut d, REV, rev.checked_add(1).ok_or(BAD)?);
    Ok(())
}
