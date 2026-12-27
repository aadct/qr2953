// Single-export 20-opcode deterministic 32-bit stack VM (Zig 0.17.1)

var scratch: [256]u8 = @splat(0);

export fn scratch_ptr() [*]u8 {
    return &scratch;
}

export fn vm_exec(code_ptr: [*]const u8, code_len: usize, x: u32, y: u32, t: u32, max_steps: u32) u32 {
    const code = code_ptr[0..code_len];
    var stack: [32]u32 = @splat(0);
    var regs = [_]u32{ x, y, t, 64 };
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
