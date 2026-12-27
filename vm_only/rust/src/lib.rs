#![no_std]

use core::panic::PanicInfo;
use core::slice;

#[panic_handler]
fn panic(_info: &PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

// Static scratch buffer (no heap allocator shipped).
static mut SCRATCH: [u8; 256] = [0; 256];

#[no_mangle]
pub extern "C" fn scratch_ptr() -> *mut u8 {
    core::ptr::addr_of_mut!(SCRATCH) as *mut u8
}

#[no_mangle]
pub unsafe extern "C" fn vm_exec(
    code_ptr: *const u8,
    code_len: usize,
    x: u32,
    y: u32,
    t: u32,
    max_steps: u32,
) -> u32 {
    let code = if code_len == 0 { &[] } else { slice::from_raw_parts(code_ptr, code_len) };
    let mut stack = [0u32; 32];
    let mut regs = [x, y, t, 64u32];
    let mut sp: usize = 0;
    let mut pc: usize = 0;
    let mut steps: u32 = 0;
    let n = code.len();
    while steps < max_steps && pc < n {
        let op = code[pc];
        pc += 1;
        steps += 1;
        match op {
            0x00 => break,
            0x01 => {
                if pc >= n || sp >= 32 { return 0; }
                stack[sp] = code[pc] as u32;
                sp += 1;
                pc += 1;
            }
            0x02 => {
                if sp == 0 || sp >= 32 { return 0; }
                stack[sp] = stack[sp - 1];
                sp += 1;
            }
            0x03 => {
                if sp < 2 { return 0; }
                stack.swap(sp - 1, sp - 2);
            }
            0x04 => {
                if pc >= n || sp >= 32 { return 0; }
                stack[sp] = regs[(code[pc] & 3) as usize];
                sp += 1;
                pc += 1;
            }
            0x05 => {
                if pc >= n || sp == 0 { return 0; }
                sp -= 1;
                regs[(code[pc] & 3) as usize] = stack[sp];
                pc += 1;
            }
            0x0F => {
                if pc >= n || sp == 0 { return 0; }
                let tgt = code[pc] as usize;
                pc += 1;
                sp -= 1;
                if stack[sp] == 0 { pc = tgt; }
            }
            0x12 => {
                if sp == 0 { return 0; }
                sp -= 1;
            }
            0x13 => {
                if pc >= n { return 0; }
                pc = code[pc] as usize;
            }
            _ => {
                if !(0x06..=0x11).contains(&op) || sp < 2 { return 0; }
                let b = stack[sp - 1];
                let a = stack[sp - 2];
                sp -= 1;
                let res = match op {
                    0x06 => a.wrapping_add(b),
                    0x07 => a.wrapping_sub(b),
                    0x08 => a.wrapping_mul(b),
                    0x09 => a & b,
                    0x0A => a | b,
                    0x0B => a ^ b,
                    0x0C => a.wrapping_shl(b),
                    0x0D => a.wrapping_shr(b),
                    0x0E => if b == 0 { 0 } else { a % b },
                    0x10 => if a < b { 1 } else { 0 },
                    _ => if a == b { 1 } else { 0 },
                };
                stack[sp - 1] = res;
            }
        }
    }
    if sp > 0 { stack[sp - 1] } else { 0 }
}
