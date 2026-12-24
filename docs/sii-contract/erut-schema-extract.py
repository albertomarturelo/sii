#!/usr/bin/env python3
# Regenerate packages/core/src/portal/erut-schema.ts from a crepInternet GWT permutation (ADR-020,
# ADR-040). Run after a SII redeploy that changes the types ("scraper roto" on `erut`).
#
# Usage:
#   1. GET https://www4.sii.cl/crepInternet/crep.nocache.js          → 32-hex permutation names
#      GET https://www4.sii.cl/crepInternet/<STRONGNAME>.cache.html  → the permutation JS
#   2. python3 erut-schema-extract.py <STRONGNAME>.cache.html > ../../packages/core/src/portal/erut-schema.ts
#
# It follows rfi-schema-extract.py: the RPC type map `a[sigVar]=[instantiate, deserialize,
# serialize?]` ties a type to its functions, and each function is a list of stream calls. Only the
# types the listing carries are emitted, so nothing else of the app can be read or written.
#
# The stream function names are the permutation's obfuscated identifiers, observed in
# 9D1FF95D59B8E21374326B2209363963 (2026-12-24). A recompile renames them.
import re
import sys

if len(sys.argv) != 2:
    sys.exit('usage: erut-schema-extract.py <permutation>.cache.html')
t = open(sys.argv[1], encoding='utf-8', errors='replace').read()

READERS = re.compile(r'(?P<s>Jnb\(a,Mnb\(a\)\))|(?P<o>Cnb\(a\))|(?P<l>Nnb\(a\))|(?P<z>Lnb\(a\))|(?P<L>Qmb\(a,b\))|(?P<i>Mnb\(a\))')
WRITERS = {'Hnb': 's', 'Gnb': 'o', 'Fnb': 'i', 'Snb': 'l'}
TO = 'cl.sii.sdi.ctr.crep.to.'
READ = [TO + 'ResponseTo', TO + 'CedulaPapelTo', TO + 'ContribuyenteTo', TO + 'enums.CodErrorEnum',
        TO + 'enums.EstadoCedulaPapelEnum', TO + 'enums.MaterialCedulaEnum', TO + 'enums.OrigenEnum',
        'java.lang.Boolean', 'java.lang.Integer', 'java.lang.Long', 'java.lang.String', 'java.util.ArrayList']
WRITE = [TO + 'RepresentanteSociedadTo', 'java.lang.Long', 'java.lang.String']

def body(name):
    m = re.search(r'function ' + re.escape(name) + r'\([^)]*\)\{', t)
    if not m:
        sys.exit('missing function ' + name)
    i, depth = m.end(), 1
    while depth:
        depth += {'{': 1, '}': -1}.get(t[i], 0)
        i += 1
    return t[m.end():i - 1]

def fns(cls, k):
    sig = re.search(r"([\w$]+)='" + re.escape(cls) + r"/\d+'", t)
    if not sig:
        sys.exit('missing type ' + cls)
    for m in re.finditer(r'a\[' + re.escape(sig.group(1)) + r'\]=\[([^\]]*)\]', t):
        f = m.group(1).split(',')
        if len(f) > k and f[k] not in ('', 'undefined'):
            return f
    sys.exit(f'{cls} has no function {k}')

def read(cls):
    f = fns(cls, 1)
    return ''.join(m.lastgroup for m in READERS.finditer(body(f[0]) + ';' + body(f[1])))

def write(cls):
    if cls == 'java.lang.String':
        return 's'  # written by the stream itself
    out = ''
    for st in filter(None, body(fns(cls, 2)[2]).split(';')):
        callee = st.split('(')[0]
        if callee not in WRITERS:
            sys.exit(f'{cls}: unknown writer {st[:60]}')
        out += WRITERS[callee]
    return out

strong = re.search(r"strongName\s*=\s*'([0-9A-F]{32})'", t)
name = strong.group(1) if strong else re.search(r'([0-9A-F]{32})', sys.argv[1]).group(1)

def table(classes, op):
    return '\n'.join(f"  '{c}': '{op(c)}'," for c in sorted(classes))

print(f"""// GENERATED — do not edit by hand. The GWT-RPC field layouts of the crepInternet listing (ADR-040):
// class name → its stream ops in order, one char per op, in the alphabet of `rfi-schema.ts`.
// Derived from the compiled FieldSerializers of permutation {name}
// (observed 2026-12-24). The signatures' CRCs are read from the live permutation, never here.
// Regenerate with docs/sii-contract/erut-schema-extract.py.

/** What the listing's request may carry. */
export const ERUT_WRITE_LAYOUT: Readonly<Record<string, string>> = {{
{table(WRITE, write)}
}};

/** What the listing's answer may carry. */
export const ERUT_READ_LAYOUT: Readonly<Record<string, string>> = {{
{table(READ, read)}
}};""")
