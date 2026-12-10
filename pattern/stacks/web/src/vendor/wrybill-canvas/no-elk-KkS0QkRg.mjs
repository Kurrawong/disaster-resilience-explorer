//#region src/no-elk.ts
var e = class {
	layout() {
		return Promise.reject(/* @__PURE__ */ Error("the layered layout is not in this build"));
	}
};
//#endregion
export { e as default };
