/*
 * kenbak.js - KENBAK-1 (1971) emulator, assembler and disassembler.
 * No dependencies. Works as a browser <script> (global `Kenbak`) or in Node (require).
 * Built from the KENBAK-1 Programming Reference Manual (Kenbak Corp., 4/1/71).
 *
 * The machine in one paragraph: 256 bytes of memory, and the registers ARE memory:
 *   000 A   001 B   002 X   003 P (program counter)   200 output lamps
 *   201/202/203 carry+overflow for A/B/X   377 input buttons
 * Instructions are 1 or 2 bytes. P points at the CURRENT instruction while it runs and
 * is advanced at the end (so STORE A,P jumps to A+2, as the manual says).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Kenbak = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var OUTPUT = 128, INPUT = 255;
  var oct = function (n, w) { var s = (n & 255).toString(8); while (s.length < (w || 3)) s = "0" + s; return s; };

  /* ------------------------------------------------------------------ CPU + console */
  function Kenbak1() {
    this.mem = new Uint8Array(256);
    this.ar = 0;          // console Address Register (separate from P)
    this.running = false; // Run state vs Halt state
    this.on = true;       // power switch
    this.sel = null;      // console control lamp: "input" | "address" | "memory" | null
    this.latch = 0;       // last byte shown by Memory Read / Store
    this.steps = 0;
  }
  var K = Kenbak1.prototype;

  // Execute exactly one instruction at P.
  K.step = function () {
    var m = this.mem, p = m[3], op = m[p], hi = op >> 6, mid = (op >> 3) & 7, lo = op & 7;
    var b2 = m[(p + 1) & 255], len = 2, np = -1, r, v, a, k, x, res;

    if (lo === 0) {                                   // HALT (b7=0) / NOOP (b7=1)
      len = 1; if (!(op & 128)) this.running = false;
    } else if (lo === 1) {                            // shifts & rotates of A or B, 1-4 places
      len = 1; r = (mid & 4) ? 1 : 0; v = m[r];
      for (k = (mid & 3) || 4; k > 0; k--) {
        v = hi === 0 ? (v >> 1) | (v & 128)           // SFTR: sign bit is replicated
          : hi === 1 ? ((v >> 1) | (v << 7)) & 255    // ROTR
          : hi === 2 ? (v << 1) & 255                 // SFTL: zero fill
          : ((v << 1) | (v >> 7)) & 255;              // ROTL
      }
      m[r] = v;
    } else if (lo === 2) {                            // SET 0/1 and SKP 0/1 on one bit of memory
      v = m[b2]; k = (v >> mid) & 1;
      if (hi < 2) m[b2] = hi ? (v | (1 << mid)) : (v & ~(1 << mid) & 255);
      else if (k === (hi & 1)) len = 4;               // skip the next 2 bytes
    } else if (mid >= 4) {                            // JPD JPI JMD JMI (hi: 0=A 1=B 2=X 3=unconditional)
      v = hi < 3 ? m[hi] : 0;
      if (hi === 3 || (lo === 3 ? v !== 0 : lo === 4 ? v === 0 : lo === 5 ? v > 127 : lo === 6 ? v < 128 : (v > 0 && v < 128))) {
        a = (mid & 1) ? m[b2] : b2;                   // odd = indirect
        if (mid >= 6) { m[a] = (p + 2) & 255; a = (a + 1) & 255; } // jump-and-mark stores return address
        np = a;
      }
    } else {                                          // ADD SUB LOAD STORE / OR AND LNEG
      a = lo === 3 ? (p + 1) & 255 : lo === 4 ? b2 : lo === 5 ? m[b2] : lo === 6 ? (b2 + m[2]) & 255 : (m[b2] + m[2]) & 255;
      v = m[a];
      if (hi < 3) {
        r = hi; x = m[r];
        if (mid === 0 || mid === 1) {
          res = mid ? x - v : x + v;
          var cf = mid ? x < v : res > 255; res &= 255;
          var of = mid ? (((x ^ v) & (x ^ res)) & 128) : ((~(x ^ v) & (x ^ res)) & 128);
          m[r] = res; m[129 + r] = (cf ? 2 : 0) | (of ? 1 : 0);
        } else if (mid === 2) m[r] = v;               // LOAD
        else m[a] = x;                                // STORE (immediate form stores into the 2nd byte)
      } else if (mid === 0) m[0] |= v;                // OR  (A)
      else if (mid === 2) m[0] &= v;                  // AND (A)
      else if (mid === 3) m[0] = (-v) & 255;          // LNEG: A = 0 - operand
    }
    m[3] = np >= 0 ? np : (m[3] + len) & 255;         // re-read P: STORE x,P changes it
    this.steps++;
  };

  K.run = function (n) { while (this.running && n-- > 0) this.step(); };

  // --- front-panel console (the buttons on the real machine) ---
  var halted = function (c) { return c.on && !c.running; };
  K.pressData = function (bit) { if (this.on) { this.mem[INPUT] |= 1 << bit; this.sel = "input"; } };
  K.clear   = function () { if (this.on) { this.mem[INPUT] = 0; this.sel = "input"; } };
  K.display = function () { if (halted(this)) this.sel = "address"; };
  K.set     = function () { if (halted(this)) { this.ar = this.mem[INPUT]; this.sel = "address"; } };
  K.read    = function () { if (halted(this)) { this.latch = this.mem[this.ar]; this.ar = (this.ar + 1) & 255; this.sel = "memory"; } };
  K.store   = function () { if (halted(this)) { this.latch = this.mem[this.ar] = this.mem[INPUT]; this.ar = (this.ar + 1) & 255; this.sel = "memory"; } };
  K.start   = function () { if (this.on) { this.running = true; this.sel = null; } };
  K.stop    = function () { this.running = false; };
  K.stepOnce = function () { if (this.on) { this.step(); this.running = false; } };  // STOP held + START
  K.power = function (on) {
    this.on = !!on; this.running = false; this.sel = null;
    if (on) { for (var i = 0; i < 256; i++) this.mem[i] = (Math.random() * 256) | 0; this.ar = (Math.random() * 256) | 0; }
  };
  K.lamps = function () {
    var s = this.sel, d = s === "input" ? this.mem[INPUT] : s === "address" ? this.ar : s === "memory" ? this.latch : this.mem[OUTPUT];
    return { on: this.on, data: this.on ? d : 0, input: this.on && s === "input", address: this.on && s === "address", memory: this.on && s === "memory", run: this.on && this.running };
  };

  /* ------------------------------------------------------------------ disassembler */
  var NAMES = { 0: "A", 1: "B", 2: "X", 3: "P", 128: "OUTPUT", 129: "OFA", 130: "OFB", 131: "OFX", 255: "INPUT" };
  var num = function (n) { return n === 0 ? "0" : "0" + n.toString(8); };
  var ad = function (n) { return NAMES[n] || num(n); };
  var COND_NAMES = ["NZ", "Z", "NEG", "POS", "POSNZ"];

  function disasm(m, p) {
    p &= 255; var op = m[p], b2 = m[(p + 1) & 255], hi = op >> 6, mid = (op >> 3) & 7, lo = op & 7, R = "ABX", o;
    if (lo === 0) return { text: op & 128 ? "NOOP" : "HALT", len: 1 };
    if (lo === 1) return { text: ["SFTR", "ROTR", "SFTL", "ROTL"][hi] + " " + ((mid & 4) ? "B" : "A") + ((mid & 3) || 4), len: 1 };
    if (lo === 2) return { text: ["SET0", "SET1", "SKP0", "SKP1"][hi] + " " + mid + "," + ad(b2), len: 2 };
    if (mid >= 4) return { text: ["JPD", "JPI", "JMD", "JMI"][mid - 4] + " " + (hi === 3 ? "UNC" : R[hi] + "," + COND_NAMES[lo - 3]) + "," + ad(b2), len: 2 };
    o = ["#" + num(b2), ad(b2), "(" + ad(b2) + ")", ad(b2) + ",X", "(" + ad(b2) + "),X"][lo - 3];
    if (hi < 3) return { text: ["ADD", "SUB", "LOAD", "STORE"][mid] + " " + R[hi] + "," + o, len: 2 };
    return mid === 1 ? { text: "?? (unused)", len: 2 } : { text: { 0: "OR", 2: "AND", 3: "LNEG" }[mid] + " " + o, len: 2 };
  }

  /* ------------------------------------------------------------------ assembler */
  /*
   * label: MNEMONIC operands   ; comment
   *   ADD|SUB|LOAD|STORE  A|B|X, operand        AND|OR|LNEG  operand   (A is implied)
   *   operand:  #const  addr  (addr)  addr,X  (addr),X
   *   JPD|JPI|JMD|JMI  A|B|X,cond,target   or   UNC,target     cond: NZ Z NEG POS POSNZ
   *   SET0|SET1|SKP0|SKP1 bit,addr     SFTR|SFTL|ROTR|ROTL A1..B4     HALT  NOOP
   *   ORG n    DB n[,n...]      numbers: 10 decimal, 012 octal, 0b101, 0x1F; symbols A B X P OUTPUT INPUT
   */
  var SYM = { A: 0, B: 1, X: 2, P: 3, OUTPUT: 128, INPUT: 255, OFA: 129, OFB: 130, OFX: 131 };
  var REG = { A: 0, B: 1, X: 2 }, ALU = { ADD: 0, SUB: 1, LOAD: 2, STORE: 3 }, LOGIC = { OR: 0, AND: 2, LNEG: 3 };
  var JMP = { JPD: 4, JPI: 5, JMD: 6, JMI: 7 }, COND = { NZ: 3, Z: 4, NEG: 5, POS: 6, POSNZ: 7 };
  var BITOP = { SET0: 0, SET1: 1, SKP0: 2, SKP1: 3 }, SHIFT = { SFTR: 0, ROTR: 1, SFTL: 2, ROTL: 3 };

  function assemble(src) {
    var labels = {}, errors = [], items = [], pass = 1, pc = 4;

    function atom(x) {
      if (/^0b[01]+$/i.test(x)) return parseInt(x.slice(2), 2);
      if (/^0x[0-9a-f]+$/i.test(x)) return parseInt(x, 16);
      if (/^0[0-7]*$/.test(x)) return parseInt(x, 8);
      if (/^[1-9]\d*$/.test(x)) return parseInt(x, 10);
      var u = x.toUpperCase();
      if (SYM[u] !== undefined) return SYM[u];
      if (labels[u] !== undefined) return labels[u];
      if (pass === 1 && /^[A-Z_]\w*$/.test(u)) return 0;
      throw new Error("unknown symbol or bad number: " + x);
    }
    function val(s) {
      s = (s || "").replace(/\s+/g, ""); if (!s) throw new Error("missing value");
      return s.split(/(?=[+-])/).reduce(function (t, x) {
        var g = 1; if (x[0] === "-") { g = -1; x = x.slice(1); } else if (x[0] === "+") x = x.slice(1);
        return t + g * atom(x);
      }, 0);
    }
    function B(s) { var v = val(s); if (v < -128 || v > 255) throw new Error("value out of range: " + s); return v & 255; }
    function operand(base, s) {
      var m; s = s.trim();
      if (s[0] === "#") return [base | 3, B(s.slice(1))];
      if ((m = /^\(\s*(.+?)\s*\)\s*,\s*X$/i.exec(s))) return [base | 7, B(m[1])];
      if ((m = /^\(\s*(.+?)\s*\)$/.exec(s))) return [base | 5, B(m[1])];
      if ((m = /^(.+?)\s*,\s*X$/i.exec(s))) return [base | 6, B(m[1])];
      return [base | 4, B(s)];
    }
    function encode(it) {
      var op = it.op, a = it.args, m, parts, r, c;
      if (op === "HALT") return [0];
      if (op === "NOOP") return [128];
      if (op === "DB") return a.split(",").map(B);
      if (SHIFT[op] !== undefined) {
        if (!(m = /^([AB])\s*([1-4])$/i.exec(a))) throw new Error(op + " needs A1..A4 or B1..B4");
        return [(SHIFT[op] << 6) | (((m[1].toUpperCase() === "B" ? 4 : 0) | (m[2] & 3)) << 3) | 1];
      }
      if (ALU[op] !== undefined) {
        if (!(m = /^([ABX])\s*,\s*(.+)$/i.exec(a))) throw new Error(op + " needs a register: " + op + " A,operand");
        return operand((REG[m[1].toUpperCase()] << 6) | (ALU[op] << 3), m[2]);
      }
      if (LOGIC[op] !== undefined) return operand(192 | (LOGIC[op] << 3), a);
      if (BITOP[op] !== undefined) {
        parts = a.split(","); if (parts.length !== 2) throw new Error(op + " needs bit,address");
        var bit = val(parts[0]); if (bit < 0 || bit > 7) throw new Error("bit must be 0-7");
        return [(BITOP[op] << 6) | (bit << 3) | 2, B(parts[1])];
      }
      if (JMP[op] !== undefined) {
        parts = a.split(",").map(function (s) { return s.trim(); });
        if (parts[0].toUpperCase() === "UNC") { r = 3; c = 4; parts = parts.slice(1); }
        else { r = REG[parts[0].toUpperCase()]; c = COND[(parts[1] || "").toUpperCase()]; parts = parts.slice(2); }
        if (r === undefined || c === undefined || parts.length !== 1) throw new Error(op + " needs A|B|X,cond,target or UNC,target (cond: NZ Z NEG POS POSNZ)");
        return [(r << 6) | (JMP[op] << 3) | c, B(parts[0])];
      }
      throw new Error("unknown instruction: " + op);
    }

    var parsed = src.split("\n").map(function (raw, i) {
      var s = raw.replace(/;.*$/, "").trim(), lab = null, m = /^([A-Za-z_]\w*):\s*(.*)$/.exec(s);
      if (m) { lab = m[1].toUpperCase(); s = m[2]; }
      var w = /^(\S+)\s*(.*)$/.exec(s);
      return { n: i + 1, lab: lab, op: w ? w[1].toUpperCase() : "", args: w ? w[2].trim() : "", raw: raw.trim() };
    });

    for (pass = 1; pass <= 2; pass++) {
      pc = 4; items = [];
      parsed.forEach(function (it) {
        var b;
        try {
          if (it.lab !== null) {
            if (pass === 1) { if (labels[it.lab] !== undefined) throw new Error("duplicate label " + it.lab); labels[it.lab] = pc; }
          }
          if (!it.op) return;
          if (it.op === "ORG") { pc = B(it.args); return; }
          try { b = encode(it); }
          catch (e) { if (pass === 2) throw e; b = [0, 0].slice(0, /^(HALT|NOOP|SFTR|SFTL|ROTR|ROTL|DB)$/.test(it.op) ? 1 : 2); }
          if (pc + b.length > 256) throw new Error("program runs past address 377");
          if (pass === 2) items.push({ addr: pc, bytes: b, src: it.raw });
          pc += b.length;
        } catch (e) { if (pass === 2 || /duplicate/.test(e.message)) errors.push("line " + it.n + ": " + e.message); }
      });
    }
    var listing = items.map(function (it) {
      var bytes = it.bytes.map(function (x) { return oct(x); }).join(" ");
      return oct(it.addr) + "  " + (bytes + "       ").slice(0, 8) + "  " + it.src;
    });
    return { ok: errors.length === 0, errors: errors, listing: listing, items: items,
             start: labels.START !== undefined ? labels.START : (items.length ? items[0].addr : 4) };
  }

  // Copy an assembled program into memory and point P at its start.
  function load(k, res) {
    res.items.forEach(function (it) { it.bytes.forEach(function (b, j) { k.mem[(it.addr + j) & 255] = b; }); });
    k.mem[3] = res.start; k.running = false;
  }

  return { Kenbak1: Kenbak1, assemble: assemble, load: load, disasm: disasm, oct: oct, NAMES: NAMES };
});
