// 20-opcode deterministic 32-bit stack VM (QRVM v1)
// Zig 0.17.1 freestanding wasm32-unknown-unknown WITH std.heap.wasm_allocator (BrkAllocator)

const std = @import("std");

const alloc_impl = std.heap.wasm_allocator;

// Exports matching blood_alloc(size, align) / blood_free(ptr, size) contract for apples-to-apples comparison.
// Align header prefix stores the real alignment so free(ptr, size) is sound for any power-of-two align.
export fn zig_alloc(size: usize, alignment: usize) ?[*]u8 {
    if (size == 0 or alignment == 0 or !std.math.isPowerOfTwo(alignment)) return null;
    const real_align = @max(alignment, 16);
    const total = std.math.add(usize, size, real_align) catch return null;
    const base = alloc_impl.rawAlloc(total, std.mem.Alignment.fromByteUnits(real_align), @returnAddress()) orelse return null;
    const user_ptr = base + real_align;
    const hdr: *align(1) usize = @ptrCast(user_ptr - @sizeOf(usize));
    hdr.* = real_align;
    return user_ptr;
}

export fn zig_free(ptr: ?[*]u8, size: usize) void {
    const user_ptr = ptr orelse return;
    if (size == 0) return;
    const hdr: *align(1) const usize = @ptrCast(user_ptr - @sizeOf(usize));
    const real_align = hdr.*;
    const total = size + real_align;
    const base = user_ptr - real_align;
    alloc_impl.rawFree(base[0..total], std.mem.Alignment.fromByteUnits(real_align), @returnAddress());
}

const preset_0 = [_]u8{
    0x04, 0x00, 0x04, 0x02, 0x06,
    0x04, 0x01, 0x04, 0x02, 0x07,
    0x0B, 0x01, 0x03, 0x08,
    0x04, 0x00, 0x04, 0x01, 0x0B, 0x01, 0x01, 0x0D,
    0x0B, 0x00,
};

const preset_1 = [_]u8{
    0x04, 0x00, 0x04, 0x02, 0x06,
    0x04, 0x01, 0x04, 0x02, 0x06,
    0x09, 0x0F, 0x19,
    0x04, 0x00, 0x04, 0x01, 0x0B, 0x04, 0x02, 0x06, 0x01, 0x02, 0x0C,
    0x00,
    0x01, 0xFF, 0x00,
};

const preset_2 = [_]u8{
    0x04, 0x03, 0x01, 0x01, 0x0D, 0x05, 0x03,
    0x04, 0x00, 0x04, 0x03, 0x07, 0x05, 0x00,
    0x04, 0x01, 0x04, 0x03, 0x07, 0x05, 0x01,
    0x04, 0x00, 0x02, 0x08,
    0x04, 0x01, 0x02, 0x08,
    0x06, 0x01, 0x03, 0x0D, 0x04, 0x02, 0x06,
    0x04, 0x00, 0x04, 0x01, 0x08, 0x01, 0x04, 0x0D, 0x04, 0x02, 0x07,
    0x0B, 0x00,
};

const default_max_steps: u32 = 128;

export fn preset_count() u32 {
    return 3;
}

fn presetSlice(id: u32) []const u8 {
    return switch (id) {
        0 => preset_0[0..],
        1 => preset_1[0..],
        2 => preset_2[0..],
        else => &[_]u8{},
    };
}

export fn preset_len(id: u32) u32 {
    return @intCast(presetSlice(id).len);
}

export fn preset_copy(id: u32, out_ptr: [*]u8, out_len: usize) u32 {
    const src = presetSlice(id);
    if (src.len == 0 or out_len < src.len) return 0;
    for (src, 0..) |b, i| {
        out_ptr[i] = b;
    }
    return @intCast(src.len);
}

fn crc32Slice(data: []const u8) u32 {
    var crc: u32 = 0xFFFFFFFF;
    for (data) |b| {
        crc ^= @as(u32, b);
        var bit: u32 = 0;
        while (bit < 8) : (bit += 1) {
            const mask: u32 = 0 -% (crc & 1);
            crc = (crc >> 1) ^ (0xEDB88320 & mask);
        }
    }
    return crc ^ 0xFFFFFFFF;
}

export fn crc32(ptr: [*]const u8, len: usize) u32 {
    return crc32Slice(ptr[0..len]);
}

fn evalInner(code: []const u8, x: u32, y: u32, t: u32, size: u32, max_steps: u32) u32 {
    var stack: [32]u32 = @splat(0);
    var regs = [_]u32{ x, y, t, size };
    var sp: usize = 0;
    var pc: usize = 0;
    var steps: u32 = 0;
    const n = code.len;
    while (steps < max_steps and pc < n) {
        const op = code[pc];
        pc += 1;
        steps += 1;
        switch (op) {
            0x00 => break,
            0x01 => {
                if (pc >= n or sp >= 32) return 0;
                stack[sp] = @as(u32, code[pc]);
                sp += 1;
                pc += 1;
            },
            0x02 => {
                if (sp == 0 or sp >= 32) return 0;
                stack[sp] = stack[sp - 1];
                sp += 1;
            },
            0x03 => {
                if (sp < 2) return 0;
                const tmp = stack[sp - 1];
                stack[sp - 1] = stack[sp - 2];
                stack[sp - 2] = tmp;
            },
            0x04 => {
                if (pc >= n or sp >= 32) return 0;
                stack[sp] = regs[code[pc] & 3];
                sp += 1;
                pc += 1;
            },
            0x05 => {
                if (pc >= n or sp == 0) return 0;
                sp -= 1;
                regs[code[pc] & 3] = stack[sp];
                pc += 1;
            },
            0x0F => {
                if (pc >= n or sp == 0) return 0;
                const target = @as(usize, code[pc]);
                pc += 1;
                sp -= 1;
                if (stack[sp] == 0) pc = target;
            },
            0x12 => {
                if (sp == 0) return 0;
                sp -= 1;
            },
            0x13 => {
                if (pc >= n) return 0;
                pc = @as(usize, code[pc]);
            },
            else => {
                if (op < 0x06 or op > 0x11 or sp < 2) return 0;
                const b = stack[sp - 1];
                const a = stack[sp - 2];
                sp -= 1;
                const res: u32 = switch (op) {
                    0x06 => a +% b,
                    0x07 => a -% b,
                    0x08 => a *% b,
                    0x09 => a & b,
                    0x0A => a | b,
                    0x0B => a ^ b,
                    0x0C => a << @intCast(b & 31),
                    0x0D => a >> @intCast(b & 31),
                    0x0E => if (b == 0) 0 else a % b,
                    0x10 => if (a < b) 1 else 0,
                    else => if (a == b) 1 else 0,
                };
                stack[sp - 1] = res;
            },
        }
    }
    return if (sp > 0) stack[sp - 1] else 0;
}

export fn vm_exec(code_ptr: [*]const u8, code_len: usize, x: u32, y: u32, t: u32, max_steps: u32) u32 {
    return evalInner(code_ptr[0..code_len], x, y, t, 64, max_steps);
}

fn renderInner(code: []const u8, frame: u32, size: u32, max_steps: u32, out: []u8) u32 {
    const s = @as(usize, size);
    if (s == 0 or s > 256 or out.len < s * s) return 0;
    var idx: usize = 0;
    var y: u32 = 0;
    while (y < size) : (y += 1) {
        var x: u32 = 0;
        while (x < size) : (x += 1) {
            out[idx] = @truncate(evalInner(code, x, y, frame, size, max_steps) & 0xFF);
            idx += 1;
        }
    }
    return crc32Slice(out[0 .. s * s]);
}

export fn render_vm(
    code_ptr: [*]const u8,
    code_len: usize,
    frame: u32,
    size: u32,
    max_steps: u32,
    out_ptr: [*]u8,
    out_len: usize,
) u32 {
    return renderInner(code_ptr[0..code_len], frame, size, max_steps, out_ptr[0..out_len]);
}

export fn render_preset(id: u32, frame: u32, size: u32, out_ptr: [*]u8, out_len: usize) u32 {
    const src = presetSlice(id);
    if (src.len == 0) return 0;
    return renderInner(src, frame, size, default_max_steps, out_ptr[0..out_len]);
}
