---
"@hey-proxie/toolchain": patch
---

`blankComments` reads nested JSX elements closed by the wrong name (`x=<a>{` repeated, then `}</b>` repeated) in linear time, where it was quadratic. Output is unchanged.
