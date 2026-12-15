//! A league-attested, club-bound grant. Membership never follows a signing key.
//! Seats survive key changes. No credential, evidence or identity document is stored.
use super::*;
const SIZE: usize = 144;
const RANK: usize = 96;
const LEFT: usize = 104;
const CREDIT: usize = 112;
const VERSION: usize = 120;
const ACTIVE: usize = 128;

fn seat(program: &Pubkey, book: &Pubkey, club: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"founder", book.as_ref(), club.as_ref()], program)
}
fn verify_club(
    program: &Pubkey,
    operator: &Pubkey,
    bb: &Pubkey,
    id: &Pubkey,
    club: &AccountInfo,
    revision: u64,
) -> Result<Pubkey, ProgramError> {
    let expected =
        Pubkey::find_program_address(&[b"club", operator.as_ref(), id.as_ref()], program).0;
    let c = club.try_borrow_data()?;
    require(
        club.owner == program
            && *club.key == expected
            && c.len() == LEN
            && key(&c, BB) == *bb
            && key(&c, ID) == *id
            && key(&c, LEAGUE) == *operator
            && num(&c, DUE) == 0
            && num(&c, REV) == revision,
    )?;
    Ok(key(&c, OWNER))
}
// Opening and resuming require the current owner. The league can freeze unilaterally.
pub(super) fn change(
    program: &Pubkey,
    book: &Pubkey,
    a: &[AccountInfo],
    x: &[u8],
) -> ProgramResult {
    require(x.len() == 90)?;
    let id = key(x, 2);
    let group = key(x, 34);
    let rank = num(x, 66);
    let revision = num(x, 74);
    let op = x[0];
    let operator = &a[0];
    let dest = &a[7];
    let (addr, bump) = seat(program, book, &id);
    require(addr == *dest.key && (1..=100000).contains(&rank) && group != Pubkey::default())?;
    let owner = verify_club(program, operator.key, a[4].key, &id, &a[8], num(x, 82))?;
    require(*a[9].key == owner && (op == 134 || a[9].is_signer))?;
    if op == 133 {
        require(a.len() == 12 && revision == 0)?;
        allocate(
            program,
            operator,
            dest,
            &a[5],
            &[b"founder", book.as_ref(), id.as_ref(), &[bump]],
            SIZE,
        )?;
        for (kind, value, lock) in [
            (b"claim".as_slice(), group.as_ref(), &a[10]),
            (b"rank".as_slice(), &x[66..74], &a[11]),
        ] {
            let (p, nonce) = Pubkey::find_program_address(&[kind, book.as_ref(), value], program);
            require(*lock.key == p)?;
            allocate(
                program,
                operator,
                lock,
                &a[5],
                &[kind, book.as_ref(), value, &[nonce]],
                32,
            )?;
            set(&mut lock.try_borrow_mut_data()?, 0, &addr);
        }
        let mut s = dest.try_borrow_mut_data()?;
        set(&mut s, 0, book);
        set(&mut s, 32, &id);
        set(&mut s, 64, &group);
        put(&mut s, RANK, rank);
        put(&mut s, LEFT, 5_000_000);
        put(&mut s, CREDIT, ((100000 - rank) * 250000 + 49999) / 99999);
        put(&mut s, VERSION, 1);
        s[ACTIVE] = 1;
    } else {
        let mut s = dest.try_borrow_mut_data()?;
        require(
            a.len() == 10
                && dest.owner == program
                && s.len() == SIZE
                && key(&s, 0) == *book
                && key(&s, 32) == id
                && key(&s, 64) == group
                && num(&s, RANK) == rank
                && num(&s, VERSION) == revision
                && (s[ACTIVE] == 1) == (op == 134),
        )?;
        s[ACTIVE] = if op == 134 { 0 } else { 1 };
        put(&mut s, VERSION, revision.checked_add(1).ok_or(BAD)?);
    }
    Ok(())
}
// Extra accounts and revisions are mandatory on all stages of restricted settlement.
pub(super) fn debit(
    program: &Pubkey,
    book: &Pubkey,
    a: &[AccountInfo],
    x: &[u8],
    pool: &[u8],
) -> ProgramResult {
    let pay = x[0] == 132;
    let i = if pay { 11 } else { 10 };
    let starter = pay && pool[185] == 5;
    require(a.len() == i + 3 + if starter { 5 } else { 0 } && x.len() == 90)?;
    let id = key(pool, 96);
    let owner = verify_club(program, a[0].key, a[4].key, &id, &a[i + 1], num(x, 82))?;
    if pool[185] == 5 {
        require(num(&a[i + 1].try_borrow_data()?, ARREARS) == 0)?;
    }
    require(
        *a[i + 2].key == owner
            && a[i + 2].is_signer
            && key(pool, 64) != owner
            && key(pool, 64) != *a[i + 1].key,
    )?;
    let dest = &a[i];
    let mut s = dest.try_borrow_mut_data()?;
    require(
        dest.owner == program
            && s.len() == SIZE
            && *dest.key == seat(program, book, &id).0
            && key(&s, 0) == *book
            && key(&s, 32) == id
            && s[ACTIVE] == 1
            && num(&s, VERSION) == num(x, 74),
    )?;
    // Settle title and price in one transaction. The unique obligation commits
    // to the exact mint and club. No token account exists for free players.
    if starter {
        let vendor = &a[14];
        let title = &a[15];
        require(
            vendor.is_signer
                && *vendor.key == key(pool, 64)
                && *title.owner == TOKEN
                && title.key != a[4].key,
        )?;
        let mint = title.try_borrow_data()?;
        require(
            mint.len() == 82
                && mint[0..4] == [0; 4]
                && num(&mint, 36) == 1
                && mint[44] == 0
                && mint[45] == 1
                && mint[46..50] == [0; 4],
        )?;
        let product = format!(
            r#"["founder-product","{}","founderStarter","{}"]"#,
            id, title.key
        );
        require(
            solana_program::hash::hash(product.as_bytes()).to_bytes() == key(x, 34).to_bytes(),
        )?;
        resale::issue(program, book, a, &id, num(x, 66))?;
        move_tokens(&a[16], &a[17], vendor, title.key, a[i + 1].key, 1, &[])?;
    }
    // Reserve against the cap once. Failed CPIs roll back. Frozen reservations retain their original purpose.
    if x[0] == 130 {
        let off = if pool[185] < 7 { LEFT } else { CREDIT };
        let remaining = num(&s, off).checked_sub(num(x, 66)).ok_or(BAD)?;
        put(&mut s, off, remaining);
    }
    Ok(())
}
