//! Two-club playtest. The manager signs every debit. The pinned league signer
//! attests private eligibility, control groups, wage evidence and role decisions.
//! Title and wage custody belong exclusively to the program-derived authorities.
#![allow(unexpected_cfgs, deprecated)]
use solana_program::{
    account_info::AccountInfo,
    clock::Clock,
    entrypoint,
    entrypoint::ProgramResult,
    hash::hash,
    instruction::{AccountMeta, Instruction},
    program::{invoke, invoke_signed},
    program_error::ProgramError,
    pubkey,
    pubkey::Pubkey,
    rent::Rent,
    system_instruction, system_program,
    sysvar::Sysvar,
};
entrypoint!(process);
const TOKEN: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA: Pubkey = pubkey!("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const DAY: u64 = 86400;
const YEAR: u64 = 52 * DAY;
const WEEK: u64 = 7 * DAY;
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
// Fixed wire layout shared with paid-term.js. A term is never closed or reused.
const REV: usize = 0;
const MODE: usize = 8;
const END: usize = 16;
const PRICE: usize = 24;
const HOLD: usize = 32;
const CLOSE: usize = 40;
const LOCK: usize = 48;
const GRANT: usize = 56;
const BAN: usize = 64;
const START: usize = 72;
const MINT: usize = 80;
const BB: usize = 112;
const LEAGUE: usize = 144;
const PAY: usize = 176;
const OWNER: usize = 208;
const CLUB: usize = 240;
const GROUP: usize = 272;
const PROOF: usize = 304;
const COMMIT: usize = 336;
const FIRST: usize = 368;
const SECOND: usize = 496;
const RECOVERY: usize = 624;
const LEN: usize = 656;
const ACTIVE: u64 = 1;
const OPEN: u64 = 2;
const WAITING: u64 = 3;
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
// Each identity holds two (mint,until) slots. The original group keeps
// its history independently of future changes of control over a club.
fn limit<'a>(
    program: &Pubkey,
    d: &[u8],
    a: &[AccountInfo<'a>],
    account: &AccountInfo<'a>,
    identity: &Pubkey,
    kind: u8,
    now: u64,
    until: u64,
) -> ProgramResult {
    let seeds: &[&[u8]] = &[
        b"limit",
        &d[LEAGUE..LEAGUE + 32],
        &d[BB..BB + 32],
        &[kind],
        identity.as_ref(),
    ];
    let (address, bump) = Pubkey::find_program_address(seeds, program);
    require(address == *account.key)?;
    if account.data_is_empty() {
        require(until == u64::MAX)?;
        allocate(
            program,
            &a[1],
            account,
            &a[4],
            &[seeds[0], seeds[1], seeds[2], seeds[3], seeds[4], &[bump]],
            80,
        )?;
    }
    require(account.owner == program && account.data_len() == 80)?;
    let mut row = account.try_borrow_mut_data()?;
    let mint = key(d, MINT);
    let pos = [0, 40]
        .into_iter()
        .find(|&i| {
            if until == u64::MAX {
                num(&row, i + 32) <= now
            } else {
                key(&row, i) == mint && num(&row, i + 32) == u64::MAX
            }
        })
        .ok_or(BAD)?;
    set(&mut row, pos, &mint);
    put(&mut row, pos + 32, until);
    Ok(())
}
fn live(d: &[u8], now: u64) -> ProgramResult {
    require(num(d, MODE) == ACTIVE && now < num(d, END))
}
fn bid_slot(d: &[u8], wallet: &Pubkey) -> Result<usize, ProgramError> {
    [FIRST, SECOND]
        .into_iter()
        .find(|&i| key(d, i) == *wallet)
        .ok_or(BAD)
}
// Common accounts: term, league, title mint, token program, system program.
// Every instruction includes the expected revision. A retry cannot charge twice.
fn process(program: &Pubkey, a: &[AccountInfo], x: &[u8]) -> ProgramResult {
    require(a.len() >= 5 && x.len() >= 9 && *a[3].key == TOKEN)?;
    let op = x[0];
    let rev = num(x, 1);
    let x = &x[9..];
    let term = &a[0];
    let league = &a[1];
    let mint = a[2].key;
    let (address, bump) = Pubkey::find_program_address(&[b"term", mint.as_ref()], program);
    let seeds: &[&[u8]] = &[b"term", mint.as_ref(), &[bump]];
    require(address == *term.key)?;
    let now = u64::try_from(Clock::get()?.unix_timestamp).map_err(|_| BAD)?;
    if op == 0 {
        require(
            a.len() == 11
                && x.len() == 144
                && rev == 0
                && league.is_signer
                && a[5].is_signer
                && a[5].key != league.key,
        )?;
        require(
            num(x, 0) >= now + 3 * DAY
                && num(x, 0) <= now + YEAR
                && key(x, 80) != *a[5].key
                && key(x, 80) != Pubkey::default()
                && key(x, 80) != *league.key
                && key(x, 80) != address,
        )?;
        for (i, supply) in [(2, 1), (6, 0)] {
            let m = a[i].try_borrow_data()?;
            require(
                *a[i].owner == TOKEN
                    && m.len() == 82
                    && m[45] == 1
                    && m[44] == 0
                    && m[..4] == [0; 4]
                    && m[46..50] == [0; 4]
                    && (supply == 0 || num(&m, 36) == supply),
            )?;
        }
        require(
            a[6].key != mint && key(x, 16) != Pubkey::default() && key(x, 48) != Pubkey::default(),
        )?;
        allocate(program, league, term, &a[4], seeds, LEN)?;
        let mut d = term.try_borrow_data()?.to_vec();
        put(&mut d, REV, 1);
        put(&mut d, MODE, ACTIVE);
        put(&mut d, END, num(x, 0));
        put(&mut d, GRANT, num(x, 8));
        set(&mut d, MINT, mint);
        set(&mut d, BB, a[6].key);
        set(&mut d, LEAGUE, league.key);
        set(&mut d, PAY, &key(x, 80));
        require(key(x, 112) != *a[5].key && key(x, 112) != Pubkey::default())?;
        set(&mut d, RECOVERY, &key(x, 112));
        set(&mut d, OWNER, a[5].key);
        set(&mut d, CLUB, &key(x, 16));
        set(&mut d, GROUP, &key(x, 48));
        check_token(&a[9], term.key, a[6].key)?;
        let treasury = Pubkey::find_program_address(&[b"treasury", mint.as_ref()], program).0;
        check_token(&a[10], &treasury, mint)?;
        term.try_borrow_mut_data()?.copy_from_slice(&d);
        return move_tokens(&a[7], &a[8], &a[5], mint, term.key, 1, &[]);
    }
    require(term.owner == program && term.data_len() == LEN)?;
    let mut d = term.try_borrow_data()?.to_vec();
    require(rev == num(&d, REV) && key(&d, MINT) == *mint && key(&d, LEAGUE) == *league.key)?;
    let bb = key(&d, BB);
    let pay = key(&d, PAY);
    let owner = key(&d, OWNER);
    let end = num(&d, END);
    let price = num(&d, PRICE);
    let held = num(&d, HOLD);
    let mode = num(&d, MODE);
    let (treasury, tb) = Pubkey::find_program_address(&[b"treasury", mint.as_ref()], program);
    match op {
        1 => {
            // Publish a binding quote. Increases reset the clock and unwind an insufficient approval.
            require(
                league.is_signer
                    && mode == ACTIVE
                    && x.len() == 72
                    && a.len() == 7
                    && (price == 0 || now < end),
            )?;
            let wage = num(x, 0);
            require(wage > 0 && key(x, 8) != Pubkey::default() && wage != price)?;
            if wage > price {
                put(&mut d, END, end.max(now + 3 * DAY));
            }
            if held > 0 && held < wage {
                move_tokens(&a[5], &a[6], term, &bb, &owner, held, seeds)?;
                put(&mut d, HOLD, 0);
            }
            put(&mut d, PRICE, wage);
            set(&mut d, PROOF, &key(x, 8));
            require(key(x, 40) != Pubkey::default())?;
            set(&mut d, COMMIT, &key(x, 40));
        }
        2 => {
            // Full pre-funded ceiling, or exact current quote. Manager and league co-sign.
            live(&d, now)?;
            require(
                x.len() == 16
                    && a.len() == 8
                    && league.is_signer
                    && a[5].is_signer
                    && *a[5].key == owner
                    && held == 0,
            )?;
            let amount = num(x, 0);
            require(amount > 0 && amount >= price && num(x, 8) == end)?;
            move_tokens(&a[6], &a[7], &a[5], &bb, term.key, amount, &[])?;
            put(&mut d, HOLD, amount);
        }
        3 => {
            // Any relayer can settle with league attestation. No former manager signature.
            require(
                x.len() == 1
                    && a.len() == 10
                    && mode == ACTIVE
                    && now >= end
                    && price > 0
                    && x[0] <= 1,
            )?;
            let refused = x[0] == 1;
            require(league.is_signer)?;
            let renewed = held >= price && !refused;
            if renewed {
                move_tokens(&a[5], &a[6], term, &bb, &pay, price, seeds)?;
                put(&mut d, END, end + YEAR);
                put(&mut d, PRICE, 0);
            } else {
                move_tokens(&a[8], &a[9], term, mint, &treasury, 1, seeds)?;
                put(&mut d, MODE, OPEN);
                put(&mut d, CLOSE, now + DAY);
                put(&mut d, START, now);
                put(&mut d, BAN, if refused { end + WEEK } else { 0 });
            }
            let refund = if renewed { held - price } else { held };
            if refund > 0 {
                move_tokens(&a[5], &a[7], term, &bb, &owner, refund, seeds)?;
            }
            put(&mut d, HOLD, 0);
        }

        4 => {
            // One claim per club and group. A waiting pool reopens only with a funded bid.
            require(
                x.len() == 136
                    && a.len() == 10
                    && league.is_signer
                    && a[5].is_signer
                    && a[5].key != league.key
                    && *a[5].key != pay
                    && *a[5].key != key(&d, RECOVERY),
            )?;
            let club = key(x, 0);
            let group = key(x, 32);
            let role = key(x, 64);
            require([club, group, role].iter().all(|p| *p != Pubkey::default()))?;
            require(now >= num(&d, BAN) || group != key(&d, GROUP))?;
            if mode == WAITING {
                require(key(x, 96) != Pubkey::default() && key(x, 96) != key(&d, COMMIT))?;
                set(&mut d, COMMIT, &key(x, 96));
                put(&mut d, MODE, OPEN);
                put(&mut d, CLOSE, now + DAY);
                put(&mut d, START, now);
            } else {
                require(mode == OPEN && now < num(&d, CLOSE) && key(x, 96) == key(&d, COMMIT))?;
            }
            let slot = [FIRST, SECOND]
                .into_iter()
                .find(|&i| key(&d, i) == Pubkey::default())
                .ok_or(BAD)?;
            for i in [FIRST, SECOND] {
                require(
                    key(&d, i) != *a[5].key && key(&d, i + 32) != club && key(&d, i + 64) != group,
                )?;
            }
            let amount = reserve(&d)?;
            require(amount == num(x, 128))?;
            limit(program, &d, a, &a[8], &club, 0, now, u64::MAX)?;
            limit(program, &d, a, &a[9], &group, 1, now, u64::MAX)?;
            move_tokens(&a[6], &a[7], &a[5], &bb, term.key, amount, &[])?;
            set(&mut d, slot, a[5].key);
            set(&mut d, slot + 32, &club);
            set(&mut d, slot + 64, &group);
            set(&mut d, slot + 96, &role);
        }
        5 => {
            require(
                league.is_signer
                    && mode == OPEN
                    && now < num(&d, CLOSE)
                    && x.is_empty()
                    && a.len() == 10
                    && a[5].is_signer,
            )?;
            let i = bid_slot(&d, a[5].key)?;
            limit(program, &d, a, &a[8], &key(&d, i + 32), 0, now, 0)?;
            limit(program, &d, a, &a[9], &key(&d, i + 64), 1, now, 0)?;
            move_tokens(&a[7], &a[6], term, &bb, a[5].key, reserve(&d)?, seeds)?;
            d[i..i + 128].fill(0);
        }
        6 => {
            // Published seed commitment, deterministic ordering, atomic refunds and slot release.
            require(
                x.len() == 33
                    && mode == OPEN
                    && now >= num(&d, CLOSE)
                    && league.is_signer
                    && a.len() >= 10,
            )?;
            require(
                hash(&x[..32]).to_bytes() == key(&d, COMMIT).to_bytes() && treasury == *a[7].key,
            )?;
            let mask = x[32];
            let filled = (key(&d, FIRST) != Pubkey::default()) as u8
                + 2 * (key(&d, SECOND) != Pubkey::default()) as u8;
            require(mask & !filled == 0 && a.len() == 10 + 3 * filled.count_ones() as usize)?;
            let winner = match mask {
                0 => 0,
                1 => FIRST,
                2 => SECOND,
                _ => {
                    if (key(&d, FIRST + 32) < key(&d, SECOND + 32)) == (x[0] & 1 == 0) {
                        FIRST
                    } else {
                        SECOND
                    }
                }
            };
            let mut j = 10;
            let amount = reserve(&d)?;
            for i in [FIRST, SECOND] {
                let manager = key(&d, i);
                if manager == Pubkey::default() {
                    continue;
                }
                let until = if i == winner { now + WEEK } else { 0 };
                limit(program, &d, a, &a[j + 1], &key(&d, i + 32), 0, now, until)?;
                limit(program, &d, a, &a[j + 2], &key(&d, i + 64), 1, now, until)?;
                if i == winner {
                    move_tokens(&a[5], &a[6], term, &bb, &pay, amount, seeds)?;
                } else {
                    move_tokens(&a[5], &a[j], term, &bb, &manager, amount, seeds)?;
                }
                j += 3;
            }
            if winner == 0 {
                put(&mut d, MODE, WAITING);
            } else {
                let group = key(&d, winner + 64);
                if group != key(&d, GROUP) {
                    put(&mut d, GRANT, 0);
                }
                move_tokens(
                    &a[8],
                    &a[9],
                    &a[7],
                    mint,
                    term.key,
                    1,
                    &[b"treasury", mint.as_ref(), &[tb]],
                )?;
                let next = next_end(&d);
                require(now < next)?;
                put(&mut d, END, next);
                put(&mut d, MODE, ACTIVE);
                put(&mut d, PRICE, 0);
                put(&mut d, LOCK, now + WEEK);
                d.copy_within(winner..winner + 128, OWNER);
            }
            d[FIRST..RECOVERY].fill(0);
            put(&mut d, CLOSE, 0);
        }

        7 => {
            // Custodied resale. Both managers and the league sign the same settlement.
            live(&d, now)?;
            require(
                league.is_signer
                    && a.len() == 12
                    && x.len() == 112
                    && now >= num(&d, LOCK)
                    && price == 0
                    && held == 0,
            )?;
            require(
                a[5].is_signer
                    && a[6].is_signer
                    && *a[5].key == owner
                    && a[6].key != a[5].key
                    && a[6].key != league.key
                    && *a[6].key != pay
                    && *a[6].key != key(&d, RECOVERY),
            )?;
            let sale = num(x, 0);
            let wages = num(x, 8);
            let club = key(x, 16);
            let group = key(x, 48);
            let review = key(x, 80);
            require(
                sale > 0
                    && wages > 0
                    && club != key(&d, CLUB)
                    && [club, group, review]
                        .iter()
                        .all(|p| *p != Pubkey::default()),
            )?;
            let claim = num(&d, GRANT);
            let recovered = claim.min(sale);
            if recovered > 0 {
                move_tokens(&a[7], &a[8], &a[6], &bb, &key(&d, RECOVERY), recovered, &[])?;
            }
            if recovered < sale {
                move_tokens(&a[7], &a[9], &a[6], &bb, &owner, sale - recovered, &[])?;
            }
            move_tokens(&a[7], &a[10], &a[6], &bb, &pay, wages, &[])?;
            check_token(&a[11], term.key, mint)?;
            let carried = if group == key(&d, GROUP) {
                claim - recovered
            } else {
                0
            };
            put(&mut d, GRANT, carried);
            set(&mut d, OWNER, a[6].key);
            set(&mut d, CLUB, &club);
            set(&mut d, GROUP, &group);
            set(&mut d, PROOF, &review);
        }
        _ => return Err(BAD),
    }
    put(&mut d, REV, rev.checked_add(1).ok_or(BAD)?);
    term.try_borrow_mut_data()?.copy_from_slice(&d);
    Ok(())
}
fn next_end(d: &[u8]) -> u64 {
    let anchor = num(d, END);
    let start = num(d, START);
    anchor + ((start - anchor + 4 * DAY) / YEAR + 1) * YEAR
}
fn reserve(d: &[u8]) -> Result<u64, ProgramError> {
    let remaining = (next_end(d) - num(d, START)).div_ceil(DAY) * DAY;
    u64::try_from((num(d, PRICE) as u128 * remaining as u128).div_ceil(YEAR as u128))
        .map_err(|_| BAD)
}
