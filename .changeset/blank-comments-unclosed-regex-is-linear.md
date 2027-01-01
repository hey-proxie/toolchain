---
"@hey-proxie/toolchain": patch
---

`blankComments` (and so `localImports`) no longer reads a line again for each `/` on it that may begin a regex literal and never closes (HEY-686): `[/` repeated on one line took quadratic time. A regex literal on its own line after a block's `}` is now read as one where the line before ends in a lone CR, U+2028 or U+2029. No other output changes. atomaut's copy of this scanner can take both fixes over.
