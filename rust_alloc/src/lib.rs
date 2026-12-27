#![no_std]

use core::panic::PanicInfo;
use core::slice;
use dlmalloc::Dlmalloc;

#[panic_handler]
fn panic(_info: &PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

// Single-threaded wasm32 free-list allocator (dlmalloc, same core allocator as Rust std on wasm32).
static mut ALLOC: Dlmalloc = Dlmalloc::new();

#[no_mangle]
pub unsafe extern "C" fn rust_alloc(size: usize, align: usize) -> *mut u8 {
    if size == 0 || align == 0 || !align.is_power_of_two() {
        return core::ptr::null_mut();
    }
    let a = core::ptr::addr_of_mut!(ALLOC);
    (*a).malloc(size, align)
}

#[no_mangle]
pub unsafe extern "C" fn rust_free(ptr: *mut u8, size: usize) {
    if ptr.is_null() {
        return;
    }
    let a = core::ptr::addr_of_mut!(ALLOC);
    // dlmalloc::free recovers the chunk header; pass min align 16 matching host allocations.
    (*a).free(ptr, size, 16);
}

// Preset 0 (24 B): (((x + t) ^ (y - t)) * 3) ^ ((x ^ y) >> 1)
static PRESET_0: [u8; 24] = [
    0x04, 0x00, 0x04, 0x02, 0x06,
    0x04, 0x01, 0x04, 0x02, 0x07,
    0x0B, 0x01, 0x03, 0x08,
    0x04, 0x00, 0x04, 0x01, 0x0B, 0x01, 0x01, 0x0D,
    0x0B, 0x00,
];

// Preset 1 (28 B): if ((x + t) & (y + t)) == 0 { 255 } else { ((x ^ y) + t) << 2 }
static PRESET_1: [u8; 28] = [
    0x04, 0x00, 0x04, 0x02, 0x06,
    0x04, 0x01, 0x04, 0x02, 0x06,
    0x09, 0x0F, 0x19,
    0x04, 0x00, 0x04, 0x01, 0x0B, 0x04, 0x02, 0x06, 0x01, 0x02, 0x0C,
    0x00,
    0x01, 0xFF, 0x00,
];

// Preset 2 (49 B): Moire plasma
static PRESET_2: [u8; 49] = [
    0x04, 0x03, 0x01, 0x01, 0x0D, 0x05, 0x03,
    0x04, 0x00, 0x04, 0x03, 0x07, 0x05, 0x00,
    0x04, 0x01, 0x04, 0x03, 0x07, 0x05, 0x01,
    0x04, 0x00, 0x02, 0x08,
    0x04, 0x01, 0x02, 0x08,
    0x06, 0x01, 0x03, 0x0D, 0x04, 0x02, 0x06,
    0x04, 0x00, 0x04, 0x01, 0x08, 0x01, 0x04, 0x0D, 0x04, 0x02, 0x07,
    0x0B, 0x00,
];

const DEFAULT_MAX_STEPS: u32 = 128;

#[no_mangle]
pub extern "C" fn preset_count() -> u32 {
    3
}

#[no_mangle]
pub extern "C" fn preset_len(id: u32) -> u32 {
    match id {
        0 => PRESET_0.len() as u32,
        1 => PRESET_1.len() as u32,
        2 => PRESET_2.len() as u32,
        _ => 0,
    }
}

fn preset_slice(id: u32) -> &'static [u8] {
    match id {
        0 => &PRESET_0,
        1 => &PRESET_1,
        2 => &PRESET_2,
        _ => &[],
    }
}

#[no_mangle]
pub unsafe extern "C" fn preset_copy(id: u32, out_ptr: *mut u8, out_len: usize) -> u32 {
    let src = preset_slice(id);
    if src.is_empty() || out_len < src.len() {
        return 0;
    }
    let out = slice::from_raw_parts_mut(out_ptr, out_len);
    for i in 0..src.len() {
        out[i] = src[i];
    }
    src.len() as u32
}

fn crc32_slice(data: &[u8]) -> u32 {
    let mut crc: u32 = 0xFFFF_FFFF;
    for &b in data {
        crc ^= b as u32;
        for _ in 0..8 {
            let mask = (crc & 1).wrapping_neg();
            crc = (crc >> 1) ^ (0xEDB8_8320 & mask);
        }
    }
    crc ^ 0xFFFF_FFFF
}

#[no_mangle]
pub unsafe extern "C" fn crc32(ptr: *const u8, len: usize) -> u32 {
    if len == 0 {
        return crc32_slice(&[]);
    }
    crc32_slice(slice::from_raw_parts(ptr, len))
}

fn eval_inner(code: &[u8], x: u32, y: u32, t: u32, size: u32, max_steps: u32) -> u32 {
    let mut stack = [0u32; 32];
    let mut regs = [x, y, t, size];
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
                let target = code[pc] as usize;
                pc += 1;
                sp -= 1;
                if stack[sp] == 0 {
                    pc = target;
                }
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
    eval_inner(code, x, y, t, 64, max_steps)
}

fn render_inner(code: &[u8], frame: u32, size: u32, max_steps: u32, out: &mut [u8]) -> u32 {
    let s = size as usize;
    if s == 0 || s > 256 || out.len() < s * s {
        return 0;
    }
    let mut idx = 0usize;
    for y in 0..size {
        for x in 0..size {
            out[idx] = (eval_inner(code, x, y, frame, size, max_steps) & 0xFF) as u8;
            idx += 1;
        }
    }
    crc32_slice(&out[..s * s])
}

#[no_mangle]
pub unsafe extern "C" fn render_vm(
    code_ptr: *const u8,
    code_len: usize,
    frame: u32,
    size: u32,
    max_steps: u32,
    out_ptr: *mut u8,
    out_len: usize,
) -> u32 {
    let code = if code_len == 0 { &[] } else { slice::from_raw_parts(code_ptr, code_len) };
    let out = if out_len == 0 { &mut [] } else { slice::from_raw_parts_mut(out_ptr, out_len) };
    render_inner(code, frame, size, max_steps, out)
}

#[no_mangle]
pub unsafe extern "C" fn render_preset(
    id: u32,
    frame: u32,
    size: u32,
    out_ptr: *mut u8,
    out_len: usize,
) -> u32 {
    let src = preset_slice(id);
    if src.is_empty() {
        return 0;
    }
    let out = if out_len == 0 { &mut [] } else { slice::from_raw_parts_mut(out_ptr, out_len) };
    render_inner(src, frame, size, DEFAULT_MAX_STEPS, out)
}
