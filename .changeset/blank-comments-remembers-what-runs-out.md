---
"@hey-proxie/toolchain": patch
---

`blankComments` reads a `.tsx` or `.jsx` text of repeated unclosed `x=<a>{` or `x=<a<` in linear time, not quadratic (HEY-257). Its output is unchanged.
