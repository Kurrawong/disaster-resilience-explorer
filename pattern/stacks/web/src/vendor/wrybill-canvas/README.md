# wrybill canvas for the data sources screen

`catalog-canvas.js` is [wrybill](https://github.com/recalcitrantsupplant/wrybill) (MIT) at commit
9f78995: its `<wrybill-canvas>` element and the core it needs, with `web/src/catalog-canvas.ts`,
which reads `pattern/catalog/catalog.ttl` into a tree. ELK, the layered layout, is left out
(`web/src/no-elk.ts`); the screen draws the nested layout only. `catalog-canvas.d.ts` holds its
types.

Build it again from the repository root, with a wrybill checkout beside this repository for its
`node_modules`. The build keeps the other files here, so delete the old `.js` and `.mjs` files
first:

```bash
rm -f pattern/stacks/web/src/vendor/wrybill-canvas/*.js pattern/stacks/web/src/vendor/wrybill-canvas/*.mjs
```

```bash
W=$(mktemp -d) && git -C ../wrybill archive 9f78995 packages | tar -x -C $W
```

```bash
for p in core canvas render style; do [ -e ../wrybill/packages/$p/node_modules ] && ln -sfn $PWD/../wrybill/packages/$p/node_modules $W/packages/$p/node_modules; done; ln -sfn $PWD/../wrybill/node_modules $W/node_modules
```

```bash
cd web && WRYBILL=$W ../../wrybill/node_modules/.bin/vite build --mode catalog
```
