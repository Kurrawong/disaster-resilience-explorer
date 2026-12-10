//#region \0rolldown/runtime.js
var e = Object.defineProperty, t = (t, n) => {
	let r = {};
	for (var i in t) e(r, i, {
		get: t[i],
		enumerable: !0
	});
	return n || e(r, Symbol.toStringTag, { value: "Module" }), r;
};
//#endregion
//#region ../../../../../tmp/claude-1000/s/164252618299/scratchpad/wrybill-9f78995/packages/core/src/rdf.ts
function n(e) {
	let t = /* @__PURE__ */ new Map();
	for (let n of e) {
		let e = t.get(n.subject.value);
		e || t.set(n.subject.value, e = /* @__PURE__ */ new Map());
		let r = e.get(n.predicate.value);
		r || e.set(n.predicate.value, r = []), r.push(n.object);
	}
	return t;
}
function r(e, t) {
	let n = (e ?? []).filter((e) => e.termType === "Literal");
	if (!n.length) return;
	let r = [...n].sort((e, t) => e.value.localeCompare(t.value));
	return r.find((e) => e.language === t) ?? r.find((e) => e.language.split("-")[0] === t) ?? r.find((e) => !e.language) ?? r[0];
}
var i = (e, t) => r(e, t)?.value, a = (e, t) => [...new Set((e ?? []).filter((e) => e.termType === "Literal" && (!e.language || e.language.split("-")[0] === t)).map((e) => e.value))].sort();
function o(e, t) {
	let n = "http://www.w3.org/1999/02/22-rdf-syntax-ns#", r = [], i = /* @__PURE__ */ new Set();
	for (let a = t; a && a.value !== n + "nil" && r.length < 1e4 && !i.has(a.value); a = e.get(a.value)?.get(n + "rest")?.[0]) {
		i.add(a.value);
		let t = e.get(a.value)?.get(n + "first")?.[0];
		if (!t) break;
		r.push(t);
	}
	return r;
}
var s = (e) => (e ?? []).filter((e) => e.termType === "NamedNode").map((e) => e.value), c = "http://www.w3.org/1999/02/22-rdf-syntax-ns#", l = "http://www.w3.org/2000/01/rdf-schema#", u = "http://www.w3.org/2002/07/owl#", d = "http://www.w3.org/2004/02/skos/core#", f = "http://purl.org/dc/elements/1.1/", p = "http://purl.org/dc/terms/", m = "https://schema.org/", h = [
	u + "Class",
	l + "Class",
	u + "ObjectProperty",
	u + "DatatypeProperty",
	u + "AnnotationProperty",
	c + "Property",
	u + "NamedIndividual"
], g = {
	[u]: "owl",
	[l]: "rdfs",
	[c]: "rdf"
}, _ = (e) => {
	let t = Object.keys(g).find((t) => e.startsWith(t));
	return `${g[t]}:${e.slice(t.length)}`;
}, v = [
	l + "label",
	d + "prefLabel",
	p + "title",
	f + "title",
	m + "name"
], y = [
	d + "definition",
	l + "comment",
	p + "description",
	f + "description",
	p + "abstract"
], b = [
	l + "subClassOf",
	l + "subPropertyOf",
	c + "type"
], x = [
	l + "domain",
	l + "range",
	u + "inverseOf",
	u + "equivalentClass",
	u + "equivalentProperty"
];
function S(e, t, o = "en") {
	let g = n(e), S = (e, t) => g.get(e)?.get(t), C = (e, t) => t.reduce((t, n) => t ?? i(S(e, n), o), void 0), w = [], T = /* @__PURE__ */ new Map(), E = /* @__PURE__ */ new Set();
	for (let t of e) {
		if (t.predicate.value !== c + "type" || t.subject.termType !== "NamedNode") continue;
		let e = t.subject.value, n = t.object.value;
		if (n === u + "Ontology") {
			w.includes(e) || w.push(e);
			continue;
		}
		let r = h.indexOf(n);
		if (r < 0) continue;
		let i = T.get(e);
		(i === void 0 || r < h.indexOf(i)) && T.set(e, n), r < 2 && E.add(e);
	}
	for (let t of e) t.predicate.value === c + "type" && t.subject.termType === "NamedNode" && E.has(t.object.value) && !T.has(t.subject.value) && T.set(t.subject.value, u + "NamedIndividual");
	for (let e of w) T.delete(e);
	let ee = w.flatMap((e) => /[/#]$/.test(e) ? [e] : [e + "/", e + "#"]), te = (e) => {
		let n = s(S(e, l + "isDefinedBy"));
		if (ee.some((t) => e.startsWith(t)) || n.some((e) => w.includes(e)) || !w.length) return;
		let r = ce(e, t);
		if (r) return r.slice(0, r.indexOf(":"));
		try {
			return new URL(e).host;
		} catch {
			return "?";
		}
	}, D = /* @__PURE__ */ new Map();
	for (let [e, t] of T) {
		let n = v.reduce((t, n) => t ?? r(S(e, n), o), void 0), s = a(S(e, d + "hiddenLabel"), o), c = ae(S, e), l = te(e);
		D.set(e, {
			iri: e,
			kind: t,
			label: n?.value ?? e,
			unlabelled: n === void 0,
			...n?.language ? { lang: n.language } : {},
			notation: i(S(e, d + "notation"), o),
			definition: C(e, y),
			scopeNote: i(S(e, d + "scopeNote"), o),
			example: i(S(e, d + "example"), o),
			altLabels: a(S(e, d + "altLabel"), o),
			...s.length ? { hiddenLabels: s } : {},
			...c.length ? { mappings: c } : {},
			...ie(S(e, u + "deprecated")) ? { deprecated: !0 } : {},
			...l ? { external: l } : {},
			broader: [],
			narrower: [],
			related: [],
			schemes: []
		});
	}
	let O = (e, t) => {
		e.includes(t) || e.push(t);
	};
	for (let e of D.values()) {
		for (let t of b) for (let n of s(S(e.iri, t))) {
			let t = D.get(n);
			t && n !== e.iri && (O(e.broader, n), O(t.narrower, e.iri));
		}
		for (let t of x) for (let n of s(S(e.iri, t))) {
			let t = D.get(n);
			t && n !== e.iri && (O(e.related, n), O(t.related, e.iri));
		}
		let t = s(S(e.iri, l + "isDefinedBy")).find((e) => w.includes(e));
		(t ?? w[0]) && e.schemes.push(t ?? w[0]);
	}
	let ne = [];
	for (let e of h) {
		let t = [...D.values()].filter((t) => t.kind === e && !t.broader.length);
		if (t.length) {
			D.set(e, {
				iri: e,
				kind: e,
				group: !0,
				label: _(e),
				altLabels: [],
				broader: [],
				related: [],
				schemes: [],
				narrower: t.map((e) => e.iri)
			});
			for (let n of t) n.broader.push(e);
			ne.push(e);
		}
	}
	let re = w.map((e) => {
		let t = C(e, [
			p + "title",
			f + "title",
			l + "label",
			d + "prefLabel",
			m + "name"
		]);
		return {
			iri: e,
			label: t ?? e,
			unlabelled: t === void 0,
			definition: C(e, [
				p + "description",
				f + "description",
				p + "abstract",
				l + "comment",
				d + "definition"
			]),
			topConcepts: ne
		};
	}), oe = /* @__PURE__ */ new Set();
	for (let t of e) v.includes(t.predicate.value) && t.object.termType === "Literal" && t.object.language && T.has(t.subject.value) && oe.add(t.object.language);
	return {
		schemes: re,
		concepts: D,
		prefixes: t,
		languages: [...oe].sort(),
		quads: e,
		style: "owl"
	};
}
//#endregion
//#region ../../../../../tmp/claude-1000/s/164252618299/scratchpad/wrybill-9f78995/packages/core/src/roles.ts
var C = "http://www.w3.org/2004/02/skos/core#", w = {
	label: [
		C + "prefLabel",
		"http://www.w3.org/2000/01/rdf-schema#label",
		"https://schema.org/name",
		"http://purl.org/dc/terms/title"
	],
	alt: [C + "altLabel"],
	hidden: [C + "hiddenLabel"],
	notation: [C + "notation"],
	definition: [C + "definition"],
	parent: [C + "broader"],
	child: [C + "narrower"],
	link: [C + "related"]
}, T = "http://www.w3.org/2004/02/skos/core#", E = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type", ee = "http://www.w3.org/2000/01/rdf-schema#label", te = "https://schema.org/name", D = "http://purl.org/dc/terms/title", O = "http://purl.org/dc/terms/description", ne = "http://www.w3.org/2002/07/owl#deprecated", re = [
	"exactMatch",
	"closeMatch",
	"broadMatch",
	"narrowMatch",
	"relatedMatch"
].map((e) => T + e), ie = (e) => (e ?? []).some((e) => e.termType === "Literal" && (e.value === "true" || e.value === "1"));
function ae(e, t) {
	let n = [];
	for (let r of re) for (let i of s(e(t, r))) n.push({
		property: r,
		target: i
	});
	return n;
}
function oe(e, t, r) {
	let a = n(e), c = (e, t) => a.get(e)?.get(t), l = /* @__PURE__ */ new Map();
	for (let t of e) t.subject.termType === "NamedNode" && t.predicate.value === E && (t.object.value === T + "OrderedCollection" ? l.set(t.subject.value, !0) : t.object.value === T + "Collection" && l.set(t.subject.value, l.get(t.subject.value) ?? !1));
	for (let t of e) t.subject.termType === "NamedNode" && (t.predicate.value === T + "member" || t.predicate.value === T + "memberList") && !l.has(t.subject.value) && l.set(t.subject.value, t.predicate.value === T + "memberList");
	return [...l].sort().map(([e, n]) => {
		let l = o(a, c(e, T + "memberList")?.[0]).filter((e) => e.termType === "NamedNode").map((e) => e.value), u = [.../* @__PURE__ */ new Set([...l, ...s(c(e, T + "member")).sort()])].filter((e) => t.has(e)), d = i(c(e, T + "prefLabel"), r) ?? i(c(e, ee), r) ?? i(c(e, D), r) ?? i(c(e, te), r);
		return {
			iri: e,
			label: d ?? e,
			unlabelled: d === void 0,
			ordered: n || l.length > 0,
			members: u,
			definition: i(c(e, T + "definition"), r) ?? i(c(e, O), r),
			schemes: s(c(e, T + "inScheme"))
		};
	}).filter((e) => e.members.length);
}
var se = class extends Error {
	line;
	constructor(e, t) {
		super(e), this.name = "ParseError", this.line = t;
	}
};
function ce(e, t) {
	let n;
	for (let [r, i] of Object.entries(t)) {
		if (!i || !e.startsWith(i) || e.length === i.length) continue;
		let t = e.slice(i.length);
		if (!/^[\w.-]+$/.test(t)) continue;
		let a = `${r}:${t}`;
		(!n || a.length < n.length) && (n = a);
	}
	return n;
}
function le(e, t, o = "en", c = "skos", l, u = w) {
	if (c === "owl") return S(e, t, o);
	let d = n(e), f = (e, t) => d.get(e)?.get(t), p = /* @__PURE__ */ new Set(), m = /* @__PURE__ */ new Set(), h = /* @__PURE__ */ new Set();
	for (let t of e) {
		if (t.subject.termType !== "NamedNode" || t.object.termType !== "NamedNode") continue;
		let e = t.predicate.value, n = t.subject.value, r = t.object.value;
		e === E && r === T + "Concept" ? p.add(n) : e === E && r === T + "ConceptScheme" ? m.add(n) : e === E && (r === T + "Collection" || r === T + "OrderedCollection") ? h.add(n) : e === T + "broader" || e === T + "narrower" || e === T + "related" ? (p.add(n), p.add(r)) : e === T + "inScheme" || e === T + "topConceptOf" ? (p.add(n), m.add(r)) : e === T + "hasTopConcept" && (m.add(n), p.add(r));
	}
	if (l) {
		p.clear();
		for (let e of l) p.add(e);
	}
	for (let e of m) p.delete(e);
	for (let e of h) p.delete(e);
	let g = /* @__PURE__ */ new Map();
	for (let e of p) {
		let t = (t) => t.reduce((t, n) => t ?? i(f(e, n), o), void 0), n = (t) => [...new Set(t.flatMap((t) => a(f(e, t), o)))].sort(), s = u.label.reduce((t, n) => t ?? r(f(e, n), o), void 0), c = n(u.hidden), l = ae(f, e);
		g.set(e, {
			iri: e,
			label: s?.value ?? e,
			unlabelled: s === void 0,
			...s?.language ? { lang: s.language } : {},
			notation: t(u.notation),
			definition: t(u.definition),
			scopeNote: i(f(e, T + "scopeNote"), o),
			example: i(f(e, T + "example"), o),
			altLabels: n(u.alt),
			...c.length ? { hiddenLabels: c } : {},
			...l.length ? { mappings: l } : {},
			...ie(f(e, ne)) ? { deprecated: !0 } : {},
			broader: [],
			narrower: [],
			related: [],
			schemes: []
		});
	}
	let _ = (e, t) => {
		e.includes(t) || e.push(t);
	};
	for (let e of g.values()) {
		for (let t of u.parent.flatMap((t) => s(f(e.iri, t)))) {
			let n = g.get(t);
			n && t !== e.iri && (_(e.broader, t), _(n.narrower, e.iri));
		}
		for (let t of u.child.flatMap((t) => s(f(e.iri, t)))) {
			let n = g.get(t);
			n && t !== e.iri && (_(e.narrower, t), _(n.broader, e.iri));
		}
		for (let t of u.link.flatMap((t) => s(f(e.iri, t)))) {
			let n = g.get(t);
			n && t !== e.iri && (_(e.related, t), _(n.related, e.iri));
		}
		for (let t of [...s(f(e.iri, T + "inScheme")), ...s(f(e.iri, T + "topConceptOf"))]) m.has(t) && _(e.schemes, t);
	}
	let v = [...m].sort().map((e) => {
		let t = new Set(s(f(e, T + "hasTopConcept")).filter((e) => g.has(e)));
		for (let n of g.values()) s(f(n.iri, T + "topConceptOf")).includes(e) && t.add(n.iri);
		for (let n of t) _(g.get(n).schemes, e);
		let n = i(f(e, T + "prefLabel"), o) ?? i(f(e, D), o) ?? i(f(e, ee), o) ?? i(f(e, te), o);
		return {
			iri: e,
			label: n ?? e,
			unlabelled: n === void 0,
			definition: i(f(e, T + "definition"), o) ?? i(f(e, O), o),
			topConcepts: [...t]
		};
	}), y = oe(e, new Set(g.keys()), o);
	for (let e of y) for (let t of e.members) {
		let n = g.get(t);
		(n.collections ??= []).push(e.iri);
	}
	let b = /* @__PURE__ */ new Set();
	for (let t of e) u.label.includes(t.predicate.value) && t.object.termType === "Literal" && t.object.language && g.has(t.subject.value) && b.add(t.object.language);
	return {
		schemes: v,
		concepts: g,
		collections: y,
		prefixes: t,
		languages: [...b].sort(),
		quads: e,
		style: "skos",
		...l ? { closure: !0 } : {}
	};
}
//#endregion
//#region ../../../../../tmp/claude-1000/s/164252618299/scratchpad/wrybill-9f78995/packages/core/src/tree.ts
var k = new Intl.Collator(void 0, {
	numeric: !0,
	sensitivity: "base"
});
function ue(e, t) {
	return e.notation && t.notation ? k.compare(e.notation, t.notation) || k.compare(e.label, t.label) : k.compare(e.label, t.label) || k.compare(e.iri, t.iri);
}
var de = (e, t) => k.compare(e.label, t.label) || k.compare(e.iri, t.iri);
function fe(e, t, n = {}) {
	let { concepts: r } = e, i = n.order ?? "notation", a = i === "label" ? de : ue, o = (e) => r.get(e), s = e.schemes.find((e) => e.iri === t) ?? e.schemes[0] ?? {
		iri: "urn:wrybill:all-concepts",
		label: "All concepts",
		topConcepts: []
	}, c = /* @__PURE__ */ new Set();
	if (s.iri !== "urn:wrybill:all-concepts" && !e.closure) {
		let e = (e) => !e.schemes.length || e.schemes.includes(s.iri), t = [...s.topConcepts, ...[...r.values()].filter((e) => e.schemes.includes(s.iri)).map((e) => e.iri)];
		for (; t.length;) {
			let n = t.pop();
			if (!c.has(n)) {
				c.add(n);
				for (let r of o(n).narrower) !c.has(r) && e(o(r)) && t.push(r);
			}
		}
	}
	if (!c.size) for (let e of r.keys()) c.add(e);
	let l = (e) => [...e].sort((e, t) => a(o(e), o(t))), u = s.topConcepts.filter((e) => c.has(e)), d = /* @__PURE__ */ new Set([...u, ...[...c].filter((e) => !o(e).broader.some((e) => c.has(e)))]), f = /* @__PURE__ */ new Map(), p = {
		id: s.iri,
		label: s.label,
		unlabelled: !!s.unlabelled,
		sub: "",
		parent: null,
		kids: [],
		depth: 0,
		branch: -1,
		scheme: s
	};
	f.set(p.id, p);
	let m = (t) => t.group ? "" : t.notation ?? (t.unlabelled ? "" : ce(t.iri, e.prefixes) ?? ""), h = (e, t) => {
		let n = o(e), r = {
			id: e,
			label: n.label,
			unlabelled: !!n.unlabelled,
			sub: m(n),
			parent: t.id,
			kids: [],
			depth: t.depth + 1,
			branch: t === p ? p.kids.length : t.branch,
			concept: n
		};
		return t.kids.push(e), f.set(e, r), r;
	}, g = (e) => {
		let t = e.map((e) => h(e, p));
		for (; t.length;) {
			let e = [];
			for (let n of t) for (let t of l(o(n.id).narrower.filter((e) => c.has(e) && !f.has(e)))) e.push(h(t, n));
			t = e;
		}
	};
	g(l(d));
	for (let e = l([...c].filter((e) => !f.has(e))); e.length; e = e.filter((e) => !f.has(e))) g([e[0]]);
	n.collections !== !1 && pe(f, e.collections ?? [], a), p.sub = `${[...c].filter((e) => !o(e).group).length} ${e.style === "owl" ? "terms" : e.instancesOf ? "instances" : "concepts"}`;
	let _ = [];
	(function e(t) {
		_.push(t), f.get(t).kids.forEach(e);
	})(p.id);
	let v = [], y = [], b = /* @__PURE__ */ new Set();
	for (let e of _) {
		let t = f.get(e);
		if (!t.concept) continue;
		let n = me(f, e);
		for (let r of t.concept.broader) c.has(r) && r !== n && v.push([r, e]);
		for (let n of t.concept.related) {
			if (!c.has(n)) continue;
			let t = [e, n].sort().join(" ");
			b.has(t) || (b.add(t), y.push([e, n]));
		}
	}
	return {
		root: p.id,
		nodes: f,
		order: _,
		poly: v,
		related: y,
		sorting: i
	};
}
function pe(e, t, n) {
	let r = /* @__PURE__ */ new Set(), i = [...t].sort((e, t) => k.compare(e.label, t.label) || k.compare(e.iri, t.iri));
	for (let t of i) {
		let i = t.members.filter((t) => e.has(t) && !r.has(t));
		if (!i.length || e.has(t.iri)) continue;
		let a = e.get(i[0]).parent;
		if (!a || i.some((t) => e.get(t).parent !== a)) continue;
		let o = e.get(a), s = t.ordered ? i : [...i].sort((t, r) => n(e.get(t).concept, e.get(r).concept)), c = Math.min(...s.map((e) => o.kids.indexOf(e))), l = {
			id: t.iri,
			label: t.label,
			unlabelled: !!t.unlabelled,
			sub: "",
			parent: a,
			kids: s,
			depth: o.depth + 1,
			branch: o.branch,
			collection: t
		};
		e.set(t.iri, l), o.kids = o.kids.filter((e) => !s.includes(e)), o.kids.splice(Math.min(c, o.kids.length), 0, t.iri);
		for (let n of s) {
			let i = e.get(n);
			i.parent = t.iri, r.add(n);
		}
	}
}
function me(e, t) {
	let n = e.get(t).parent;
	for (; n && e.get(n).collection;) n = e.get(n).parent;
	return n;
}
var A = (e, t) => me(e.nodes, t);
function he(e, t) {
	let n = [];
	for (let r of e.nodes.get(t).kids) e.nodes.get(r).collection ? n.push(...he(e, r)) : n.push(r);
	return n;
}
function ge(e, t) {
	if (t === e.root) return e;
	let n = /* @__PURE__ */ new Map(), r = [];
	return (function t(i) {
		r.push(i), n.set(i, e.nodes.get(i)), e.nodes.get(i).kids.forEach(t);
	})(t), n.set(t, {
		...e.nodes.get(t),
		parent: null
	}), {
		root: t,
		nodes: n,
		order: r,
		sorting: e.sorting,
		poly: e.poly.filter(([e, t]) => n.has(e) && n.has(t)),
		related: e.related.filter(([e, t]) => n.has(e) && n.has(t))
	};
}
//#endregion
//#region ../../../../../tmp/claude-1000/s/164252618299/scratchpad/wrybill-9f78995/packages/core/src/ontology.ts
var _e = "http://www.w3.org/1999/02/22-rdf-syntax-ns#", j = "http://www.w3.org/2000/01/rdf-schema#", M = "http://www.w3.org/2002/07/owl#";
M + "", j + "", M + "", M + "", M + "", _e + "";
function ve(e, t) {
	let n = "";
	return e.forEach((r, i) => {
		let a = e[i - 1], o = !a || a.punct && (a.text === "(" || a.text === "{" || a.text === "[") || r.punct && (r.text === ")" || r.text === "}" || r.text === "]" || r.text === ",");
		n += (o ? "" : " ") + t(r);
	}), n;
}
var ye = (e) => ve(e, (e) => e.text);
_e + "", j + "", j + "", j + "", j + "", j + "", M + "", M + "", M + "", M + "", _e + "", M + "";
function be(e) {
	if (!e?.length) return 0;
	let t = e.filter((t, n) => n > 0 && t.kind !== e[n - 1].kind).length;
	return e.length * 20 + t * 6 + 8;
}
var xe = (e, t, n) => t.has(n) || e.nodes.get(n).collection ? e.nodes.get(n).kids : [];
function Se(e, t) {
	let n = /* @__PURE__ */ new Set(), r = (i) => {
		n.add(i), xe(e, t, i).forEach(r);
	};
	return r(e.root), n;
}
function N(e, t, n) {
	for (; !t.has(n);) n = e.nodes.get(n).parent;
	return n;
}
function Ce(e, t, n) {
	for (let r = e.nodes.get(n).parent; r; r = e.nodes.get(r).parent) if (r === t) return !0;
	return !1;
}
var we = (e) => new Set(e.order.filter((t) => e.nodes.get(t).kids.length)), Te = (e, t) => {
	let n = e.nodes.get(e.root).depth;
	return new Set(e.order.filter((r) => {
		let i = e.nodes.get(r), a = i.depth - n;
		return i.kids.length && (i.collection ? a <= t : a < t);
	}));
}, Ee = (e, t = 250) => e.order.length - 1 <= t ? we(e) : Te(e, 1);
//#endregion
//#region ../../../../../tmp/claude-1000/s/164252618299/scratchpad/wrybill-9f78995/packages/core/src/layout/compact.ts
function De(e, t) {
	let n = /* @__PURE__ */ new Map(), r = /* @__PURE__ */ new Map(), i = /* @__PURE__ */ new Map(), a = (n) => xe(e, t, n), o = (e) => {
		let t = a(e);
		return {
			ks: t,
			subs: t.filter((e) => a(e).length),
			leaves: t.filter((e) => !a(e).length)
		};
	}, s = (e, t) => {
		let n = e.map((e) => i.get(e).w);
		return t.length && n.unshift(210), n.reduce((e, t) => e + t, 0) + 20 * (n.length - 1);
	}, c = (e, t) => ({
		x: e,
		y: t,
		w: 188,
		h: 50,
		shape: "card"
	});
	function l(e) {
		let { ks: t, subs: n, leaves: r } = o(e), a;
		if (!t.length) a = {
			w: 188,
			h: 50
		};
		else if (!n.length) a = {
			w: 210,
			h: 50 + t.length * 58
		};
		else {
			n.forEach(l);
			let e = n.map((e) => i.get(e).h);
			r.length && e.push(r.length * 58 - 8), a = {
				w: Math.max(188, s(n, r)),
				h: 90 + Math.max(...e)
			};
		}
		i.set(e, a);
	}
	function u(e, t, a) {
		let { ks: l, subs: d, leaves: f } = o(e), p = i.get(e);
		if (!l.length) {
			n.set(e, c(t, a));
			return;
		}
		if (!d.length) {
			n.set(e, c(t, a));
			let i = a + 50 + 8;
			for (let e of f) n.set(e, c(t + 22, i)), r.set(e, "stack"), i += 58;
			return;
		}
		let m = s(d, f);
		n.set(e, c(t + (p.w - 188) / 2, a));
		let h = t + (p.w - m) / 2, g = a + 50 + 40;
		if (f.length) {
			let e = g;
			for (let t of f) n.set(t, c(h + 22, e)), r.set(t, "col"), e += 58;
			h += 230;
		}
		for (let e of d) u(e, h, g), r.set(e, "sub"), h += i.get(e).w + 20;
	}
	return l(e.root), u(e.root, 0, 0), {
		boxes: n,
		kinds: r
	};
}
//#endregion
//#region ../../../../../tmp/claude-1000/s/164252618299/scratchpad/wrybill-9f78995/packages/core/src/layout/layered.ts
var Oe;
async function ke(e, t) {
	if (!Oe) {
		let { default: e } = await import("./no-elk-KkS0QkRg.mjs");
		Oe = new e();
	}
	let n = e.order.filter((e) => t.has(e)), r = [];
	for (let t of n) {
		let n = e.nodes.get(t).parent;
		n && r.push({
			id: `p ${t}`,
			sources: [n],
			targets: [t]
		});
	}
	for (let [n, i] of e.poly) t.has(n) && t.has(i) && r.push({
		id: `s ${n} ${i}`,
		sources: [n],
		targets: [i]
	});
	let i = await Oe.layout({
		id: "root",
		layoutOptions: {
			"elk.algorithm": "layered",
			"elk.direction": "DOWN",
			"elk.layered.spacing.nodeNodeBetweenLayers": "44",
			"elk.spacing.nodeNode": "14",
			"elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES"
		},
		children: n.map((e) => ({
			id: e,
			width: 188,
			height: 50
		})),
		edges: r
	}), a = /* @__PURE__ */ new Map(), o = /* @__PURE__ */ new Map();
	for (let e of i.children ?? []) a.set(e.id, {
		x: e.x ?? 0,
		y: e.y ?? 0,
		w: 188,
		h: 50,
		shape: "card"
	}), o.set(e.id, "layer");
	return {
		boxes: a,
		kinds: o
	};
}
//#endregion
//#region ../../../../../tmp/claude-1000/s/164252618299/scratchpad/wrybill-9f78995/packages/core/src/layout/nested.ts
function Ae(e, t) {
	let n = [{
		x: 0,
		w: t,
		y: 0
	}], r = [];
	for (let i of e) {
		let e = i.w + 10, a = i.h + 10, o = null;
		for (let r = 0; r < n.length; r++) {
			let i = n[r].x;
			if (i + e > t + .01) break;
			let a = 0, s = 0;
			for (let t = r; t < n.length && s < e - .01; t++) a = Math.max(a, n[t].y), s += n[t].w;
			(!o || a < o.y - .01) && (o = {
				x: i,
				y: a
			});
		}
		r.push({
			...i,
			dx: o.x,
			dy: o.y
		});
		let s = o.x, c = s + e, l = [];
		for (let e of n) {
			let t = e.x + e.w;
			t <= s || e.x >= c ? l.push(e) : (e.x < s && l.push({
				x: e.x,
				w: s - e.x,
				y: e.y
			}), t > c && l.push({
				x: c,
				w: t - c,
				y: e.y
			}));
		}
		l.push({
			x: s,
			w: e,
			y: o.y + a
		}), l.sort((e, t) => e.x - t.x), n = [];
		for (let e of l) {
			let t = n[n.length - 1];
			t && Math.abs(t.y - e.y) < .01 ? t.w += e.w : n.push({ ...e });
		}
	}
	return {
		out: r,
		w: Math.max(...r.map((e) => e.dx + e.w)),
		h: Math.max(...r.map((e) => e.dy + e.h))
	};
}
function je(e, t) {
	if (e.length === 1) return {
		out: [{
			...e[0],
			dx: 0,
			dy: 0
		}],
		w: e[0].w,
		h: e[0].h
	};
	let n = Math.max(...e.map((e) => e.w)) + 10, r = e.reduce((e, t) => e + t.w + 10, 0), i = [e, [...e].sort((e, t) => t.h - e.h || t.w - e.w)], a = null;
	return i.forEach((e, i) => {
		for (let o = 0; o <= 30; o++) {
			let s = Ae(e, n + (r - n) * o / 30), c = s.w / s.h, l = Math.max(c / t, t / c), u = s.w * s.h * l ** .6 * (i ? 1.25 : 1);
			(!a || u < a.score) && (a = {
				...s,
				score: u
			});
		}
	}), a;
}
function Me(e, t, n) {
	for (let r of e) {
		if (r.cells || r.fixed) continue;
		let i = t, a = n;
		for (let t of e) t !== r && t.dy < r.dy + r.h && t.dy + t.h > r.dy && t.dx >= r.dx + r.w && (i = Math.min(i, t.dx - 10));
		r.w = Math.max(r.w, i - r.dx);
		for (let t of e) t !== r && t.dx < r.dx + r.w && t.dx + t.w > r.dx && t.dy >= r.dy + r.h && (a = Math.min(a, t.dy - 10));
		r.h = Math.max(r.h, a - r.dy);
	}
}
function Ne(e) {
	let t = e.length, n = Math.max(1, Math.round(Math.sqrt(t * 28 * 1.6 / 198))), r = Math.ceil(t / n);
	return {
		cells: e.map((e, t) => ({
			k: e,
			dx: Math.floor(t / r) * 198,
			dy: t % r * 28
		})),
		w: n * 188 + (n - 1) * 10,
		h: r * 28 - 2
	};
}
function Pe(e, t, n = {}) {
	let r = Math.max(.6, Math.min(3, n.aspect ?? 1.6)), i = /* @__PURE__ */ new Map(), a = /* @__PURE__ */ new Map(), o = /* @__PURE__ */ new Map(), s = (n) => xe(e, t, n), c = (t) => e.nodes.get(t).rows, l = (e) => !!s(e).length || c(e) !== void 0, u = (e) => c(e) === void 0 ? 188 : 248, d = (t) => !!e.nodes.get(t).collection, f = (e) => d(e) ? 30 : 50 + be(c(e));
	function p(t) {
		let n = s(t);
		if (!n.length) {
			let n = d(t) ? {
				w: 188,
				h: 30
			} : t === e.root || c(t) ? {
				w: u(t),
				h: f(t)
			} : {
				w: 188,
				h: 26
			};
			return a.set(t, n), n;
		}
		let i = n.filter(l).map((e) => ({
			k: e,
			...p(e),
			fixed: !s(e).length
		})), m = n.filter((e) => !l(e));
		m.length && i.unshift(Ne(m));
		let h = je(i, t === e.root ? r : 1.6);
		Me(h.out, h.w, h.h), o.set(t, h.out);
		let g = {
			w: Math.max(u(t), h.w + 20),
			h: f(t) + h.h + 10
		};
		return a.set(t, g), g;
	}
	function m(t, n, r, l, u) {
		let p = a.get(t), h = d(t) ? "group" : s(t).length ? "box" : t === e.root || c(t) !== void 0 ? "card" : "row";
		i.set(t, {
			x: n,
			y: r,
			w: l ?? p.w,
			h: u ?? p.h,
			shape: h
		});
		let g = r + f(t);
		for (let e of o.get(t) ?? []) {
			let t = n + 10 + e.dx, r = g + e.dy;
			e.cells ? e.cells.forEach((e) => i.set(e.k, {
				x: t + e.dx,
				y: r + e.dy,
				w: 188,
				h: 26,
				shape: "row"
			})) : m(e.k, t, r, e.w, e.h);
		}
	}
	return p(e.root), m(e.root, 0, 0), {
		boxes: i,
		kinds: /* @__PURE__ */ new Map()
	};
}
//#endregion
//#region ../../../../../tmp/claude-1000/s/164252618299/scratchpad/wrybill-9f78995/packages/core/src/layout/index.ts
async function Fe(e, t, n, r = {}) {
	let i = Se(t, n);
	return {
		view: e,
		visible: i,
		...e === "layered" ? await ke(t, i) : e === "compact" ? De(t, n) : Pe(t, n, r)
	};
}
//#endregion
//#region ../../../../../tmp/claude-1000/s/164252618299/scratchpad/wrybill-9f78995/packages/core/src/edges.ts
function Ie(e, t) {
	let { view: n, visible: r } = t, i = [];
	if (n !== "nested") for (let t of e.order) {
		let n = e.nodes.get(t).parent;
		n && r.has(t) && i.push({
			key: `t ${t}`,
			a: n,
			b: t,
			type: "tree",
			src: [n, t]
		});
	}
	let a = /* @__PURE__ */ new Map(), o = (t, n, o) => {
		let s = N(e, r, t), c = N(e, r, n);
		if (s === c || Ce(e, s, c) || Ce(e, c, s)) return;
		let l = `${o} ${o === "rel" ? [s, c].sort().join(" ") : `${s} ${c}`}`, u = s !== t || c !== n, d = a.get(l);
		if (d && (u || !d.indirect)) return;
		let f = {
			key: l,
			a: s,
			b: c,
			type: o,
			src: [t, n],
			indirect: u
		};
		d ? i[i.indexOf(d)] = f : i.push(f), a.set(l, f);
	};
	for (let [t, n] of e.poly) o(t, n, "poly");
	for (let [t, n] of e.related) o(t, n, "rel");
	return i;
}
function Le(e, t, n, r) {
	let i = t.boxes.get(n), a = e.nodes.get(n);
	return i.shape !== "row" || a.kids.length && !t.visible.has(a.kids[0]) ? i.w : Math.min(i.w, 21 + r + 4);
}
function Re(e, t = 7) {
	let n = (e) => Math.round(e * 10) / 10, r = `M${n(e[0][0])},${n(e[0][1])}`;
	for (let i = 1; i < e.length - 1; i++) {
		let [a, o] = e[i - 1], [s, c] = e[i], [l, u] = e[i + 1], d = Math.hypot(s - a, c - o), f = Math.hypot(l - s, u - c), p = Math.min(t, d / 2, f / 2);
		r += p < .5 ? `L${n(s)},${n(c)}` : `L${n(s - (s - a) / d * p)},${n(c - (c - o) / d * p)}Q${n(s)},${n(c)} ${n(s + (l - s) / f * p)},${n(c + (u - c) / f * p)}`;
	}
	let i = e[e.length - 1];
	return r + `L${n(i[0])},${n(i[1])}`;
}
function ze(e, t) {
	let n = (e) => Math.round(e * 10) / 10, r = Math.min(e.h, 50), i = Math.min(t.h, 50), a = e.x + e.w / 2, o = e.y + r / 2, s = t.x + t.w / 2, c = t.y + i / 2, l = s - a, u = c - o;
	if (Math.abs(l) > Math.abs(u)) {
		let r = Math.sign(l), i = r > 0 ? e.x + e.w : e.x, a = r > 0 ? t.x : t.x + t.w, s = Math.max(30, Math.abs(a - i) / 2) * r;
		return `M${n(i)},${n(o)}C${n(i + s)},${n(o)} ${n(a - s)},${n(c)} ${n(a)},${n(c)}`;
	}
	let d = Math.sign(u) || 1, f = d > 0 ? e.y + r : e.y, p = d > 0 ? t.y : t.y + i, m = Math.max(30, Math.abs(p - f) / 2) * d;
	return `M${n(a)},${n(f)}C${n(a)},${n(f + m)} ${n(s)},${n(p - m)} ${n(s)},${n(p)}`;
}
function Be(e, t, n, r) {
	let i = t.get(e.a), a = t.get(e.b);
	if (!(e.type === "tree" || e.type === "poly" && n === "layered")) return ze(i, a);
	let o = e.type === "poly" ? "layer" : r.get(e.b) ?? "layer", s = i.x + 94, c = i.y + 50, l = a.x + 94, u = a.y + 25, d = c + 20, f = a.x - 11;
	if (o === "sub") return Re([
		[s, c],
		[s, d],
		[l, d],
		[l, a.y]
	]);
	if (o === "col") return Re([
		[s, c],
		[s, d],
		[f, d],
		[f, u],
		[a.x, u]
	]);
	if (o === "stack") return Re([
		[f, c],
		[f, u],
		[a.x, u]
	]);
	let p = a.y - 22;
	return Re([
		[s, c],
		[s, p],
		[l, p],
		[l, a.y]
	]);
}
//#endregion
//#region ../../wrybill/node_modules/.pnpm/minisearch@7.2.0/node_modules/minisearch/dist/es/index.js
var Ve = "ENTRIES", He = "KEYS", Ue = "VALUES", P = "", We = class {
	constructor(e, t) {
		let n = e._tree, r = Array.from(n.keys());
		this.set = e, this._type = t, this._path = r.length > 0 ? [{
			node: n,
			keys: r
		}] : [];
	}
	next() {
		let e = this.dive();
		return this.backtrack(), e;
	}
	dive() {
		if (this._path.length === 0) return {
			done: !0,
			value: void 0
		};
		let { node: e, keys: t } = F(this._path);
		if (F(t) === P) return {
			done: !1,
			value: this.result()
		};
		let n = e.get(F(t));
		return this._path.push({
			node: n,
			keys: Array.from(n.keys())
		}), this.dive();
	}
	backtrack() {
		if (this._path.length === 0) return;
		let e = F(this._path).keys;
		e.pop(), !(e.length > 0) && (this._path.pop(), this.backtrack());
	}
	key() {
		return this.set._prefix + this._path.map(({ keys: e }) => F(e)).filter((e) => e !== P).join("");
	}
	value() {
		return F(this._path).node.get(P);
	}
	result() {
		switch (this._type) {
			case Ue: return this.value();
			case He: return this.key();
			default: return [this.key(), this.value()];
		}
	}
	[Symbol.iterator]() {
		return this;
	}
}, F = (e) => e[e.length - 1], Ge = (e, t, n) => {
	let r = /* @__PURE__ */ new Map();
	if (t === void 0) return r;
	let i = t.length + 1, a = i + n, o = new Uint8Array(a * i).fill(n + 1);
	for (let e = 0; e < i; ++e) o[e] = e;
	for (let e = 1; e < a; ++e) o[e * i] = e;
	return Ke(e, t, n, r, o, 1, i, ""), r;
}, Ke = (e, t, n, r, i, a, o, s) => {
	let c = a * o;
	key: for (let l of e.keys()) if (l === P) {
		let t = i[c - 1];
		t <= n && r.set(s, [e.get(l), t]);
	} else {
		let c = a;
		for (let e = 0; e < l.length; ++e, ++c) {
			let r = l[e], a = o * c, s = a - o, u = i[a], d = Math.max(0, c - n - 1), f = Math.min(o - 1, c + n);
			for (let e = d; e < f; ++e) {
				let n = r !== t[e], o = i[s + e] + +n, c = i[s + e + 1] + 1, l = i[a + e] + 1, d = i[a + e + 1] = Math.min(o, c, l);
				d < u && (u = d);
			}
			if (u > n) continue key;
		}
		Ke(e.get(l), t, n, r, i, c, o, s + l);
	}
}, qe = class e {
	constructor(e = /* @__PURE__ */ new Map(), t = "") {
		this._size = void 0, this._tree = e, this._prefix = t;
	}
	atPrefix(t) {
		if (!t.startsWith(this._prefix)) throw Error("Mismatched prefix");
		let [n, r] = Je(this._tree, t.slice(this._prefix.length));
		if (n === void 0) {
			let [n, i] = et(r);
			for (let r of n.keys()) if (r !== P && r.startsWith(i)) {
				let a = /* @__PURE__ */ new Map();
				return a.set(r.slice(i.length), n.get(r)), new e(a, t);
			}
		}
		return new e(n, t);
	}
	clear() {
		this._size = void 0, this._tree.clear();
	}
	delete(e) {
		return this._size = void 0, Ze(this._tree, e);
	}
	entries() {
		return new We(this, Ve);
	}
	forEach(e) {
		for (let [t, n] of this) e(t, n, this);
	}
	fuzzyGet(e, t) {
		return Ge(this._tree, e, t);
	}
	get(e) {
		let t = Ye(this._tree, e);
		return t === void 0 ? void 0 : t.get(P);
	}
	has(e) {
		let t = Ye(this._tree, e);
		return t !== void 0 && t.has(P);
	}
	keys() {
		return new We(this, He);
	}
	set(e, t) {
		if (typeof e != "string") throw Error("key must be a string");
		return this._size = void 0, Xe(this._tree, e).set(P, t), this;
	}
	get size() {
		if (this._size) return this._size;
		this._size = 0;
		let e = this.entries();
		for (; !e.next().done;) this._size += 1;
		return this._size;
	}
	update(e, t) {
		if (typeof e != "string") throw Error("key must be a string");
		this._size = void 0;
		let n = Xe(this._tree, e);
		return n.set(P, t(n.get(P))), this;
	}
	fetch(e, t) {
		if (typeof e != "string") throw Error("key must be a string");
		this._size = void 0;
		let n = Xe(this._tree, e), r = n.get(P);
		return r === void 0 && n.set(P, r = t()), r;
	}
	values() {
		return new We(this, Ue);
	}
	[Symbol.iterator]() {
		return this.entries();
	}
	static from(t) {
		let n = new e();
		for (let [e, r] of t) n.set(e, r);
		return n;
	}
	static fromObject(t) {
		return e.from(Object.entries(t));
	}
}, Je = (e, t, n = []) => {
	if (t.length === 0 || e == null) return [e, n];
	for (let r of e.keys()) if (r !== P && t.startsWith(r)) return n.push([e, r]), Je(e.get(r), t.slice(r.length), n);
	return n.push([e, t]), Je(void 0, "", n);
}, Ye = (e, t) => {
	if (t.length === 0 || e == null) return e;
	for (let n of e.keys()) if (n !== P && t.startsWith(n)) return Ye(e.get(n), t.slice(n.length));
}, Xe = (e, t) => {
	let n = t.length;
	outer: for (let r = 0; e && r < n;) {
		for (let i of e.keys()) if (i !== P && t[r] === i[0]) {
			let a = Math.min(n - r, i.length), o = 1;
			for (; o < a && t[r + o] === i[o];) ++o;
			let s = e.get(i);
			if (o === i.length) e = s;
			else {
				let n = /* @__PURE__ */ new Map();
				n.set(i.slice(o), s), e.set(t.slice(r, r + o), n), e.delete(i), e = n;
			}
			r += o;
			continue outer;
		}
		let i = /* @__PURE__ */ new Map();
		return e.set(t.slice(r), i), i;
	}
	return e;
}, Ze = (e, t) => {
	let [n, r] = Je(e, t);
	if (n !== void 0) {
		if (n.delete(P), n.size === 0) Qe(r);
		else if (n.size === 1) {
			let [e, t] = n.entries().next().value;
			$e(r, e, t);
		}
	}
}, Qe = (e) => {
	if (e.length === 0) return;
	let [t, n] = et(e);
	if (t.delete(n), t.size === 0) Qe(e.slice(0, -1));
	else if (t.size === 1) {
		let [n, r] = t.entries().next().value;
		n !== P && $e(e.slice(0, -1), n, r);
	}
}, $e = (e, t, n) => {
	if (e.length === 0) return;
	let [r, i] = et(e);
	r.set(i + t, n), r.delete(i);
}, et = (e) => e[e.length - 1], tt = "or", nt = "and", rt = "and_not", it = class e {
	constructor(e) {
		if (e?.fields == null) throw Error("MiniSearch: option \"fields\" must be provided");
		let t = e.autoVacuum == null || e.autoVacuum === !0 ? ht : e.autoVacuum;
		this._options = {
			...ut,
			...e,
			autoVacuum: t,
			searchOptions: {
				...dt,
				...e.searchOptions || {}
			},
			autoSuggestOptions: {
				...ft,
				...e.autoSuggestOptions || {}
			}
		}, this._index = new qe(), this._documentCount = 0, this._documentIds = /* @__PURE__ */ new Map(), this._idToShortId = /* @__PURE__ */ new Map(), this._fieldIds = {}, this._fieldLength = /* @__PURE__ */ new Map(), this._avgFieldLength = [], this._nextId = 0, this._storedFields = /* @__PURE__ */ new Map(), this._dirtCount = 0, this._currentVacuum = null, this._enqueuedVacuum = null, this._enqueuedVacuumConditions = mt, this.addFields(this._options.fields);
	}
	add(e) {
		let { extractField: t, stringifyField: n, tokenize: r, processTerm: i, fields: a, idField: o } = this._options, s = t(e, o);
		if (s == null) throw Error(`MiniSearch: document does not have ID field "${o}"`);
		if (this._idToShortId.has(s)) throw Error(`MiniSearch: duplicate ID ${s}`);
		let c = this.addDocumentId(s);
		this.saveStoredFields(c, e);
		for (let o of a) {
			let a = t(e, o);
			if (a == null) continue;
			let s = r(n(a, o), o), l = this._fieldIds[o], u = new Set(s).size;
			this.addFieldLength(c, l, this._documentCount - 1, u);
			for (let e of s) {
				let t = i(e, o);
				if (Array.isArray(t)) for (let e of t) this.addTerm(l, c, e);
				else t && this.addTerm(l, c, t);
			}
		}
	}
	addAll(e) {
		for (let t of e) this.add(t);
	}
	addAllAsync(e, t = {}) {
		let { chunkSize: n = 10 } = t, r = {
			chunk: [],
			promise: Promise.resolve()
		}, { chunk: i, promise: a } = e.reduce(({ chunk: e, promise: t }, r, i) => (e.push(r), (i + 1) % n === 0 ? {
			chunk: [],
			promise: t.then(() => new Promise((e) => setTimeout(e, 0))).then(() => this.addAll(e))
		} : {
			chunk: e,
			promise: t
		}), r);
		return a.then(() => this.addAll(i));
	}
	remove(e) {
		let { tokenize: t, processTerm: n, extractField: r, stringifyField: i, fields: a, idField: o } = this._options, s = r(e, o);
		if (s == null) throw Error(`MiniSearch: document does not have ID field "${o}"`);
		let c = this._idToShortId.get(s);
		if (c == null) throw Error(`MiniSearch: cannot remove document with ID ${s}: it is not in the index`);
		for (let o of a) {
			let a = r(e, o);
			if (a == null) continue;
			let s = t(i(a, o), o), l = this._fieldIds[o], u = new Set(s).size;
			this.removeFieldLength(c, l, this._documentCount, u);
			for (let e of s) {
				let t = n(e, o);
				if (Array.isArray(t)) for (let e of t) this.removeTerm(l, c, e);
				else t && this.removeTerm(l, c, t);
			}
		}
		this._storedFields.delete(c), this._documentIds.delete(c), this._idToShortId.delete(s), this._fieldLength.delete(c), --this._documentCount;
	}
	removeAll(e) {
		if (e) for (let t of e) this.remove(t);
		else if (arguments.length > 0) throw Error("Expected documents to be present. Omit the argument to remove all documents.");
		else this._index = new qe(), this._documentCount = 0, this._documentIds = /* @__PURE__ */ new Map(), this._idToShortId = /* @__PURE__ */ new Map(), this._fieldLength = /* @__PURE__ */ new Map(), this._avgFieldLength = [], this._storedFields = /* @__PURE__ */ new Map(), this._nextId = 0;
	}
	discard(e) {
		let t = this._idToShortId.get(e);
		if (t == null) throw Error(`MiniSearch: cannot discard document with ID ${e}: it is not in the index`);
		this._idToShortId.delete(e), this._documentIds.delete(t), this._storedFields.delete(t), (this._fieldLength.get(t) || []).forEach((e, n) => {
			this.removeFieldLength(t, n, this._documentCount, e);
		}), this._fieldLength.delete(t), --this._documentCount, this._dirtCount += 1, this.maybeAutoVacuum();
	}
	maybeAutoVacuum() {
		if (this._options.autoVacuum === !1) return;
		let { minDirtFactor: e, minDirtCount: t, batchSize: n, batchWait: r } = this._options.autoVacuum;
		this.conditionalVacuum({
			batchSize: n,
			batchWait: r
		}, {
			minDirtCount: t,
			minDirtFactor: e
		});
	}
	discardAll(e) {
		let t = this._options.autoVacuum;
		try {
			this._options.autoVacuum = !1;
			for (let t of e) this.discard(t);
		} finally {
			this._options.autoVacuum = t;
		}
		this.maybeAutoVacuum();
	}
	replace(e) {
		let { idField: t, extractField: n } = this._options, r = n(e, t);
		this.discard(r), this.add(e);
	}
	vacuum(e = {}) {
		return this.conditionalVacuum(e);
	}
	conditionalVacuum(e, t) {
		return this._currentVacuum ? (this._enqueuedVacuumConditions = this._enqueuedVacuumConditions && t, this._enqueuedVacuum ??= this._currentVacuum.then(() => {
			let t = this._enqueuedVacuumConditions;
			return this._enqueuedVacuumConditions = mt, this.performVacuuming(e, t);
		}), this._enqueuedVacuum) : this.vacuumConditionsMet(t) === !1 ? Promise.resolve() : (this._currentVacuum = this.performVacuuming(e), this._currentVacuum);
	}
	async performVacuuming(e, t) {
		let n = this._dirtCount;
		if (this.vacuumConditionsMet(t)) {
			let t = e.batchSize || pt.batchSize, r = e.batchWait || pt.batchWait, i = 1;
			for (let [e, n] of this._index) {
				for (let [e, t] of n) for (let [r] of t) this._documentIds.has(r) || (t.size <= 1 ? n.delete(e) : t.delete(r));
				this._index.get(e).size === 0 && this._index.delete(e), i % t === 0 && await new Promise((e) => setTimeout(e, r)), i += 1;
			}
			this._dirtCount -= n;
		}
		await null, this._currentVacuum = this._enqueuedVacuum, this._enqueuedVacuum = null;
	}
	vacuumConditionsMet(e) {
		if (e == null) return !0;
		let { minDirtCount: t, minDirtFactor: n } = e;
		return t ||= ht.minDirtCount, n ||= ht.minDirtFactor, this.dirtCount >= t && this.dirtFactor >= n;
	}
	get isVacuuming() {
		return this._currentVacuum != null;
	}
	get dirtCount() {
		return this._dirtCount;
	}
	get dirtFactor() {
		return this._dirtCount / (1 + this._documentCount + this._dirtCount);
	}
	has(e) {
		return this._idToShortId.has(e);
	}
	getStoredFields(e) {
		let t = this._idToShortId.get(e);
		if (t != null) return this._storedFields.get(t);
	}
	search(t, n = {}) {
		let { searchOptions: r } = this._options, i = {
			...r,
			...n
		}, a = this.executeQuery(t, n), o = [];
		for (let [e, { score: t, terms: n, match: r }] of a) {
			let a = n.length || 1, s = {
				id: this._documentIds.get(e),
				score: t * a,
				terms: Object.keys(r),
				queryTerms: n,
				match: r
			};
			Object.assign(s, this._storedFields.get(e)), (i.filter == null || i.filter(s)) && o.push(s);
		}
		return t === e.wildcard && i.boostDocument == null || o.sort(vt), o;
	}
	autoSuggest(e, t = {}) {
		t = {
			...this._options.autoSuggestOptions,
			...t
		};
		let n = /* @__PURE__ */ new Map();
		for (let { score: r, terms: i } of this.search(e, t)) {
			let e = i.join(" "), t = n.get(e);
			t == null ? n.set(e, {
				score: r,
				terms: i,
				count: 1
			}) : (t.score += r, t.count += 1);
		}
		let r = [];
		for (let [e, { score: t, terms: i, count: a }] of n) r.push({
			suggestion: e,
			terms: i,
			score: t / a
		});
		return r.sort(vt), r;
	}
	get documentCount() {
		return this._documentCount;
	}
	get termCount() {
		return this._index.size;
	}
	static loadJSON(e, t) {
		if (t == null) throw Error("MiniSearch: loadJSON should be given the same options used when serializing the index");
		return this.loadJS(JSON.parse(e), t);
	}
	static async loadJSONAsync(e, t) {
		if (t == null) throw Error("MiniSearch: loadJSON should be given the same options used when serializing the index");
		return this.loadJSAsync(JSON.parse(e), t);
	}
	static getDefault(e) {
		if (ut.hasOwnProperty(e)) return at(ut, e);
		throw Error(`MiniSearch: unknown option "${e}"`);
	}
	static loadJS(e, t) {
		let { index: n, documentIds: r, fieldLength: i, storedFields: a, serializationVersion: o } = e, s = this.instantiateMiniSearch(e, t);
		s._documentIds = bt(r), s._fieldLength = bt(i), s._storedFields = bt(a);
		for (let [e, t] of s._documentIds) s._idToShortId.set(t, e);
		for (let [e, t] of n) {
			let n = /* @__PURE__ */ new Map();
			for (let e of Object.keys(t)) {
				let r = t[e];
				o === 1 && (r = r.ds), n.set(parseInt(e, 10), bt(r));
			}
			s._index.set(e, n);
		}
		return s;
	}
	static async loadJSAsync(e, t) {
		let { index: n, documentIds: r, fieldLength: i, storedFields: a, serializationVersion: o } = e, s = this.instantiateMiniSearch(e, t);
		s._documentIds = await xt(r), s._fieldLength = await xt(i), s._storedFields = await xt(a);
		for (let [e, t] of s._documentIds) s._idToShortId.set(t, e);
		let c = 0;
		for (let [e, t] of n) {
			let n = /* @__PURE__ */ new Map();
			for (let e of Object.keys(t)) {
				let r = t[e];
				o === 1 && (r = r.ds), n.set(parseInt(e, 10), await xt(r));
			}
			++c % 1e3 == 0 && await St(0), s._index.set(e, n);
		}
		return s;
	}
	static instantiateMiniSearch(t, n) {
		let { documentCount: r, nextId: i, fieldIds: a, averageFieldLength: o, dirtCount: s, serializationVersion: c } = t;
		if (c !== 1 && c !== 2) throw Error("MiniSearch: cannot deserialize an index created with an incompatible version");
		let l = new e(n);
		return l._documentCount = r, l._nextId = i, l._idToShortId = /* @__PURE__ */ new Map(), l._fieldIds = a, l._avgFieldLength = o, l._dirtCount = s || 0, l._index = new qe(), l;
	}
	executeQuery(t, n = {}) {
		if (t === e.wildcard) return this.executeWildcardQuery(n);
		if (typeof t != "string") {
			let e = {
				...n,
				...t,
				queries: void 0
			}, r = t.queries.map((t) => this.executeQuery(t, e));
			return this.combineResults(r, e.combineWith);
		}
		let { tokenize: r, processTerm: i, searchOptions: a } = this._options, o = {
			tokenize: r,
			processTerm: i,
			...a,
			...n
		}, { tokenize: s, processTerm: c } = o, l = s(t).flatMap((e) => c(e)).filter((e) => !!e).map(lt(o)).map((e) => this.executeQuerySpec(e, o));
		return this.combineResults(l, o.combineWith);
	}
	executeQuerySpec(e, t) {
		let n = {
			...this._options.searchOptions,
			...t
		}, r = (n.fields || this._options.fields).reduce((e, t) => ({
			...e,
			[t]: at(n.boost, t) || 1
		}), {}), { boostDocument: i, weights: a, maxFuzzy: o, bm25: s } = n, { fuzzy: c, prefix: l } = {
			...dt.weights,
			...a
		}, u = this._index.get(e.term), d = this.termResults(e.term, e.term, 1, e.termBoost, u, r, i, s), f, p;
		if (e.prefix && (f = this._index.atPrefix(e.term)), e.fuzzy) {
			let t = e.fuzzy === !0 ? .2 : e.fuzzy, n = t < 1 ? Math.min(o, Math.round(e.term.length * t)) : t;
			n && (p = this._index.fuzzyGet(e.term, n));
		}
		if (f) for (let [t, n] of f) {
			let a = t.length - e.term.length;
			if (!a) continue;
			p?.delete(t);
			let o = l * t.length / (t.length + .3 * a);
			this.termResults(e.term, t, o, e.termBoost, n, r, i, s, d);
		}
		if (p) for (let t of p.keys()) {
			let [n, a] = p.get(t);
			if (!a) continue;
			let o = c * t.length / (t.length + a);
			this.termResults(e.term, t, o, e.termBoost, n, r, i, s, d);
		}
		return d;
	}
	executeWildcardQuery(e) {
		let t = /* @__PURE__ */ new Map(), n = {
			...this._options.searchOptions,
			...e
		};
		for (let [e, r] of this._documentIds) {
			let i = n.boostDocument ? n.boostDocument(r, "", this._storedFields.get(e)) : 1;
			t.set(e, {
				score: i,
				terms: [],
				match: {}
			});
		}
		return t;
	}
	combineResults(e, t = tt) {
		if (e.length === 0) return /* @__PURE__ */ new Map();
		let n = ot[t.toLowerCase()];
		if (!n) throw Error(`Invalid combination operator: ${t}`);
		return e.reduce(n) || /* @__PURE__ */ new Map();
	}
	toJSON() {
		let e = [];
		for (let [t, n] of this._index) {
			let r = {};
			for (let [e, t] of n) r[e] = Object.fromEntries(t);
			e.push([t, r]);
		}
		return {
			documentCount: this._documentCount,
			nextId: this._nextId,
			documentIds: Object.fromEntries(this._documentIds),
			fieldIds: this._fieldIds,
			fieldLength: Object.fromEntries(this._fieldLength),
			averageFieldLength: this._avgFieldLength,
			storedFields: Object.fromEntries(this._storedFields),
			dirtCount: this._dirtCount,
			index: e,
			serializationVersion: 2
		};
	}
	termResults(e, t, n, r, i, a, o, s, c = /* @__PURE__ */ new Map()) {
		if (i == null) return c;
		for (let l of Object.keys(a)) {
			let u = a[l], d = this._fieldIds[l], f = i.get(d);
			if (f == null) continue;
			let p = f.size, m = this._avgFieldLength[d];
			for (let i of f.keys()) {
				if (!this._documentIds.has(i)) {
					this.removeTerm(d, i, t), --p;
					continue;
				}
				let a = o ? o(this._documentIds.get(i), t, this._storedFields.get(i)) : 1;
				if (!a) continue;
				let h = f.get(i), g = this._fieldLength.get(i)[d], _ = ct(h, p, this._documentCount, g, m, s), v = n * r * u * a * _, y = c.get(i);
				if (y) {
					y.score += v, gt(y.terms, e);
					let n = at(y.match, t);
					n ? n.push(l) : y.match[t] = [l];
				} else c.set(i, {
					score: v,
					terms: [e],
					match: { [t]: [l] }
				});
			}
		}
		return c;
	}
	addTerm(e, t, n) {
		let r = this._index.fetch(n, yt), i = r.get(e);
		if (i == null) i = /* @__PURE__ */ new Map(), i.set(t, 1), r.set(e, i);
		else {
			let e = i.get(t);
			i.set(t, (e || 0) + 1);
		}
	}
	removeTerm(e, t, n) {
		if (!this._index.has(n)) {
			this.warnDocumentChanged(t, e, n);
			return;
		}
		let r = this._index.fetch(n, yt), i = r.get(e);
		i == null || i.get(t) == null ? this.warnDocumentChanged(t, e, n) : i.get(t) <= 1 ? i.size <= 1 ? r.delete(e) : i.delete(t) : i.set(t, i.get(t) - 1), this._index.get(n).size === 0 && this._index.delete(n);
	}
	warnDocumentChanged(e, t, n) {
		for (let r of Object.keys(this._fieldIds)) if (this._fieldIds[r] === t) {
			this._options.logger("warn", `MiniSearch: document with ID ${this._documentIds.get(e)} has changed before removal: term "${n}" was not present in field "${r}". Removing a document after it has changed can corrupt the index!`, "version_conflict");
			return;
		}
	}
	addDocumentId(e) {
		let t = this._nextId;
		return this._idToShortId.set(e, t), this._documentIds.set(t, e), this._documentCount += 1, this._nextId += 1, t;
	}
	addFields(e) {
		for (let t = 0; t < e.length; t++) this._fieldIds[e[t]] = t;
	}
	addFieldLength(e, t, n, r) {
		let i = this._fieldLength.get(e);
		i ?? this._fieldLength.set(e, i = []), i[t] = r;
		let a = (this._avgFieldLength[t] || 0) * n + r;
		this._avgFieldLength[t] = a / (n + 1);
	}
	removeFieldLength(e, t, n, r) {
		if (n === 1) {
			this._avgFieldLength[t] = 0;
			return;
		}
		let i = this._avgFieldLength[t] * n - r;
		this._avgFieldLength[t] = i / (n - 1);
	}
	saveStoredFields(e, t) {
		let { storeFields: n, extractField: r } = this._options;
		if (n == null || n.length === 0) return;
		let i = this._storedFields.get(e);
		i ?? this._storedFields.set(e, i = {});
		for (let e of n) {
			let n = r(t, e);
			n !== void 0 && (i[e] = n);
		}
	}
};
it.wildcard = Symbol("*");
var at = (e, t) => Object.prototype.hasOwnProperty.call(e, t) ? e[t] : void 0, ot = {
	[tt]: (e, t) => {
		for (let n of t.keys()) {
			let r = e.get(n);
			if (r == null) e.set(n, t.get(n));
			else {
				let { score: e, terms: i, match: a } = t.get(n);
				r.score += e, r.match = Object.assign(r.match, a), _t(r.terms, i);
			}
		}
		return e;
	},
	[nt]: (e, t) => {
		let n = /* @__PURE__ */ new Map();
		for (let r of t.keys()) {
			let i = e.get(r);
			if (i == null) continue;
			let { score: a, terms: o, match: s } = t.get(r);
			_t(i.terms, o), n.set(r, {
				score: i.score + a,
				terms: i.terms,
				match: Object.assign(i.match, s)
			});
		}
		return n;
	},
	[rt]: (e, t) => {
		for (let n of t.keys()) e.delete(n);
		return e;
	}
}, st = {
	k: 1.2,
	b: .7,
	d: .5
}, ct = (e, t, n, r, i, a) => {
	let { k: o, b: s, d: c } = a;
	return Math.log(1 + (n - t + .5) / (t + .5)) * (c + e * (o + 1) / (e + o * (1 - s + s * r / i)));
}, lt = (e) => (t, n, r) => ({
	term: t,
	fuzzy: typeof e.fuzzy == "function" ? e.fuzzy(t, n, r) : e.fuzzy || !1,
	prefix: typeof e.prefix == "function" ? e.prefix(t, n, r) : e.prefix === !0,
	termBoost: typeof e.boostTerm == "function" ? e.boostTerm(t, n, r) : 1
}), ut = {
	idField: "id",
	extractField: (e, t) => e[t],
	stringifyField: (e, t) => e.toString(),
	tokenize: (e) => e.split(Ct),
	processTerm: (e) => e.toLowerCase(),
	fields: void 0,
	searchOptions: void 0,
	storeFields: [],
	logger: (e, t) => {
		typeof (console == null ? void 0 : console[e]) == "function" && console[e](t);
	},
	autoVacuum: !0
}, dt = {
	combineWith: tt,
	prefix: !1,
	fuzzy: !1,
	maxFuzzy: 6,
	boost: {},
	weights: {
		fuzzy: .45,
		prefix: .375
	},
	bm25: st
}, ft = {
	combineWith: nt,
	prefix: (e, t, n) => t === n.length - 1
}, pt = {
	batchSize: 1e3,
	batchWait: 10
}, mt = {
	minDirtFactor: .1,
	minDirtCount: 20
}, ht = {
	...pt,
	...mt
}, gt = (e, t) => {
	e.includes(t) || e.push(t);
}, _t = (e, t) => {
	for (let n of t) e.includes(n) || e.push(n);
}, vt = ({ score: e }, { score: t }) => t - e, yt = () => /* @__PURE__ */ new Map(), bt = (e) => {
	let t = /* @__PURE__ */ new Map();
	for (let n of Object.keys(e)) t.set(parseInt(n, 10), e[n]);
	return t;
}, xt = async (e) => {
	let t = /* @__PURE__ */ new Map(), n = 0;
	for (let r of Object.keys(e)) t.set(parseInt(r, 10), e[r]), ++n % 1e3 == 0 && await St(0);
	return t;
}, St = (e) => new Promise((t) => setTimeout(t, e)), Ct = /[\n\r\p{Z}\p{P}]+/u;
//#endregion
//#region ../../../../../tmp/claude-1000/s/164252618299/scratchpad/wrybill-9f78995/packages/core/src/search.ts
function wt(e, t) {
	let n = e.toLowerCase(), r = t.toLowerCase();
	if (!r || !n.startsWith(r)) return !1;
	let i = (e) => /[^\p{L}\p{N}]/u.test(e);
	return n.length === r.length || i(r[r.length - 1]) || i(n[r.length]);
}
var Tt = class {
	#e;
	#t;
	#n = /* @__PURE__ */ new Map();
	constructor(e) {
		this.#t = e;
		for (let t of e.nodes.values()) t.concept && t.sub && t.sub !== t.concept.notation && this.#n.set(t.sub, t);
		this.#e = new it({
			fields: [
				"label",
				"alt",
				"hidden",
				"definition"
			],
			searchOptions: {
				boost: {
					label: 3,
					alt: 2,
					hidden: 2,
					definition: .5
				},
				prefix: !0,
				fuzzy: (e) => e.length >= 5 && 1,
				combineWith: "AND"
			}
		});
		let t = [];
		for (let n of e.order) {
			let r = e.nodes.get(n).concept;
			r && t.push({
				id: n,
				label: r.label,
				alt: [...r.altLabels, ...r.searchText ?? []].join(" "),
				hidden: (r.hiddenLabels ?? []).join(" "),
				definition: r.definition ?? ""
			});
		}
		this.#e.addAll(t);
	}
	search(e, t = {}) {
		let n = e.trim();
		if (!n) return [];
		if (!/\s/.test(n)) {
			let e = this.#t.nodes.get(n.replace(/^<|>$/g, "")) ?? this.#n.get(n);
			if (e?.concept) return [{
				id: e.id,
				score: 1e3,
				labelTerms: [],
				match: {}
			}];
			let t = this.#t.order.filter((e) => {
				let t = this.#t.nodes.get(e).concept?.notation;
				return t !== void 0 && wt(t, n);
			});
			if (t.length) return t.map((e) => ({
				id: e,
				score: 100,
				labelTerms: [],
				match: {}
			}));
		}
		let r = t.definitions ? void 0 : [
			"label",
			"alt",
			"hidden"
		];
		return this.#e.search(n, { fields: r }).map((e) => ({
			id: String(e.id),
			score: e.score,
			labelTerms: Object.entries(e.match).filter(([, e]) => e.includes("label")).map(([e]) => e),
			match: e.match
		}));
	}
};
function Et(e, t) {
	let n = [], r = e.toLowerCase();
	for (let e of t) {
		if (!e) continue;
		let t = r.indexOf(e);
		for (; t >= 0;) (t === 0 || /[^\p{L}\p{N}]/u.test(r[t - 1])) && n.push([t, t + e.length]), t = r.indexOf(e, t + 1);
	}
	n.sort((e, t) => e[0] - t[0]);
	let i = [];
	for (let e of n) {
		let t = i[i.length - 1];
		t && e[0] <= t[1] ? t[1] = Math.max(t[1], e[1]) : i.push([...e]);
	}
	return i;
}
//#endregion
//#region ../../wrybill/node_modules/.pnpm/n3@2.13.9/node_modules/n3/src/IRIs.js
var I = "http://www.w3.org/1999/02/22-rdf-syntax-ns#", L = "http://www.w3.org/2001/XMLSchema#", Dt = "http://www.w3.org/2000/10/swap/", R = {
	xsd: {
		decimal: `${L}decimal`,
		boolean: `${L}boolean`,
		dateTime: `${L}dateTime`,
		double: `${L}double`,
		integer: `${L}integer`,
		string: `${L}string`
	},
	rdf: {
		type: `${I}type`,
		nil: `${I}nil`,
		first: `${I}first`,
		rest: `${I}rest`,
		langString: `${I}langString`,
		dirLangString: `${I}dirLangString`,
		reifies: `${I}reifies`
	},
	owl: { sameAs: "http://www.w3.org/2002/07/owl#sameAs" },
	r: {
		forSome: `${Dt}reify#forSome`,
		forAll: `${Dt}reify#forAll`
	},
	log: {
		implies: `${Dt}log#implies`,
		isImpliedBy: `${Dt}log#isImpliedBy`
	}
}, { xsd: Ot } = R, z = 32, B = 9, kt = 10, V = 13, At = 35, jt = 46, Mt = 58, Nt = 48, Pt = 57, Ft = 37, It = 92;
function Lt(e) {
	return e === z || e >= B && e <= V || e >= 160 && (e === 160 || e === 5760 || e >= 8192 && e <= 8202 || e === 8232 || e === 8233 || e === 8239 || e === 8287 || e === 12288 || e === 65279);
}
var Rt = /* @__PURE__ */ new Uint8Array(128);
for (let e of ",;!^#()[]{}\"'<> 	\n\v\f\r") Rt[e.charCodeAt(0)] = 1;
function zt(e) {
	return e < 128 ? Rt[e] === 1 : Lt(e);
}
function Bt(e, t, n) {
	let r = e.charCodeAt(t);
	return r === jt && (r = e.charCodeAt(++t)), t >= e.length ? n : zt(r);
}
var Vt = {
	"\\": "\\",
	"'": "'",
	"\"": "\"",
	n: "\n",
	r: "\r",
	t: "	",
	f: "\f",
	b: "\b"
}, Ht = {
	_: "_",
	"~": "~",
	".": ".",
	"-": "-",
	"!": "!",
	$: "$",
	"&": "&",
	"'": "'",
	"(": "(",
	")": ")",
	"*": "*",
	"+": "+",
	",": ",",
	";": ";",
	"=": "=",
	"/": "/",
	"?": "?",
	"#": "#",
	"@": "@",
	"%": "%"
}, Ut = /[\x00-\x20<>\\"\{\}\|\^\`]/, Wt = 1, Gt = 2, Kt = 4, qt = 8, Jt = 16, H = /* @__PURE__ */ new Uint8Array(128);
for (let e = 0; e < 128; e++) {
	let t = String.fromCharCode(e), n = t >= "A" && t <= "Z" || t >= "a" && t <= "z", r = n || t === "_" || t === "-" || t >= "0" && t <= "9";
	H[e] = (n ? Wt : 0) | (r && t !== "-" || t === ":" ? Gt : 0) | (r ? Kt : 0) | (r || t === ":" ? qt : 0) | (t in Ht ? Jt : 0);
}
function Yt(e, t, n) {
	let r = e.charCodeAt(t);
	if (r < 128) return (H[r] & n) === 0 ? 0 : 1;
	if (r >= 55296 && r <= 56191) {
		let n = e.charCodeAt(t + 1);
		return n >= 56320 && n <= 57343 ? 2 : 0;
	}
	return n >= Kt && (r === 183 || r >= 768 && r <= 879 || r === 8255 || r === 8256) ? 1 : +(r >= 192 && r <= 8191 && r !== 215 && r !== 247 && (r < 768 || r >= 880 && r !== 894) || r >= 8204 && r <= 8205 || r >= 8304 && r <= 8591 || r >= 11264 && r <= 12271 || r >= 12289 && r <= 55295 || r >= 63744 && r <= 64975 || r >= 65008 && r <= 65533);
}
function Xt(e) {
	return e < 128 && (H[e] & Jt) !== 0;
}
function Zt(e) {
	return e >= Nt && e <= Pt || e >= 65 && e <= 70 || e >= 97 && e <= 102;
}
function Qt(e, t) {
	let n = Yt(e, t, Wt);
	for (; n !== 0;) {
		t += n;
		let r = e.charCodeAt(t) === jt ? t + 1 : t, i = e.charCodeAt(r);
		n = i < 128 ? (H[i] & Kt) === 0 ? 0 : 1 : Yt(e, r, Kt), n !== 0 && (t = r);
	}
	return t;
}
function $t(e, t) {
	let n = t, r = Gt;
	for (;;) {
		let i = e.charCodeAt(t), a = i < 128 ? (H[i] & r) === 0 ? 0 : 1 : Yt(e, t, r);
		if (a === 0 && i === Ft && Zt(e.charCodeAt(t + 1)) && Zt(e.charCodeAt(t + 2)) ? a = 3 : a === 0 && i === It && Xt(e.charCodeAt(t + 1)) && (a = 2), a !== 0) n = t += a, r = qt;
		else if (i === jt && r === qt) t++;
		else return n;
	}
}
function en(e, t, n) {
	let r = Qt(e, t);
	if (e.charCodeAt(r) !== Mt) return -1;
	let i = $t(e, r + 1);
	return Bt(e, i, n) ? i : -1;
}
function tn(e) {
	return e <= 1114111 && (e < 55296 || e > 57343);
}
var nn = {
	_iri: !0,
	_unescapedIri: !0,
	_simpleQuotedString: !0,
	_langcode: !0,
	_blank: !0,
	_commentLine: !0,
	_whitespace: !0
}, rn = /$0^/, an = /\S*/y;
function U(e, t, n) {
	return e.lastIndex = n, e.exec(t);
}
function on(e, t, n) {
	return e.lastIndex = n, e.test(t);
}
function sn(e, t, n) {
	return e.lastIndex = 0, e.exec(`${t.slice(n)} `);
}
function cn(e) {
	return e === z || e === B || e === kt || e === V || e === At;
}
var ln = /^(?:prefix|base|version|graph|forsome|forall|iri|a|true|false|has|is|of|id)$/i, un = 1024, dn = class {
	constructor(e) {
		if (this._iri = /<((?:[^ <>{}\\]|\\[uU])+)>[ \t]*/y, this._unescapedIri = /<([^\x00-\x20<>\\"\{\}\|\^\`]*)>[ \t]*/y, this._simpleQuotedString = /"([^"\\\r\n]*)"(?=[^"])/y, this._simpleApostropheString = /'([^'\\\r\n]*)'(?=[^'])/y, this._langcode = /@([a-z]+(?:-[a-z0-9]+)*)(?=[^a-z0-9])/iy, this._variable = /\?(?:(?:[A-Z_a-z\xc0-\xd6\xd8-\xf6\xf8-\u02ff\u0370-\u037d\u037f-\u1fff\u200c\u200d\u2070-\u218f\u2c00-\u2fef\u3001-\ud7ff\uf900-\ufdcf\ufdf0-\ufffd]|[\ud800-\udb7f][\udc00-\udfff])(?:[\-0-9:A-Z_a-z\xb7\xc0-\xd6\xd8-\xf6\xf8-\u037d\u037f-\u1fff\u200c\u200d\u203f\u2040\u2070-\u218f\u2c00-\u2fef\u3001-\ud7ff\uf900-\ufdcf\ufdf0-\ufffd]|[\ud800-\udb7f][\udc00-\udfff])*)(?=[.,;!\^\s#()\[\]\{\}"'<>])/y, this._blank = /_:((?:[0-9A-Z_a-z\xc0-\xd6\xd8-\xf6\xf8-\u02ff\u0370-\u037d\u037f-\u1fff\u200c\u200d\u2070-\u218f\u2c00-\u2fef\u3001-\ud7ff\uf900-\ufdcf\ufdf0-\ufffd]|[\ud800-\udb7f][\udc00-\udfff])(?:\.?[\-0-9A-Z_a-z\xb7\xc0-\xd6\xd8-\xf6\xf8-\u037d\u037f-\u1fff\u200c\u200d\u203f\u2040\u2070-\u218f\u2c00-\u2fef\u3001-\ud7ff\uf900-\ufdcf\ufdf0-\ufffd]|[\ud800-\udb7f][\udc00-\udfff])*)(?:[ \t]+|(?=\.?[,;:!\^\s#()\[\]\{\}"'<>]))/y, this._number = /[\-+]?(?:(\d+\.\d*|\.?\d+)[eE][\-+]?\d+|(?=\.?\d)\d*(?:(\.)\d+)?)(?=\.?[,;:!\^\s#()\[\]\{\}"'<>])/y, this._boolean = /(?:true|false)(?=[.,;!\^\s#()\[\]\{\}"'<>])/y, this._atKeyword = /@[a-z]+(?=[\s#<:"'.])/iy, this._keyword = /(?:PREFIX|BASE|VERSION|GRAPH)(?=[\s#<"'])/iy, this._n3Verb = /(?:has|is|of)(?=[\s#()\[\]\{\}"'<>?_+\-0-9])/y, this._n3Id = /id(?=[\s#<])/y, this._shortPredicates = /a(?=[\s#()\[\]\{\}"'<>])/y, this._commentLine = /[ \t]*#([^\n\r]*)(?:\r\n|\n|\r)([ \t]*)/y, this._whitespace = /[ \t]+/y, e ||= {}, this._isImpliedBy = e.isImpliedBy, this._lineMode = !!e.lineMode) {
			this._n3Mode = !1;
			for (let e in this) !(e in nn) && this[e] instanceof RegExp && (this[e] = rn);
			this._keyword = /VERSION(?=[\s#<"])/y;
		} else this._n3Mode = e.n3 !== !1;
		if (this._directive = null, e.directives && e.directives.length !== 0) {
			for (let t of e.directives) if (!/^[a-z]+$/i.test(t) || ln.test(t)) throw Error(`Invalid directive name: "${t}"`);
			this._directive = RegExp(`(?:${e.directives.join("|")})(?=[\\s#<])`, "iy"), this._directiveMaxLength = Math.max(...e.directives.map((e) => e.length)), this._directiveStarts = e.directives.map((e) => e[0].toLowerCase() + e[0].toUpperCase()).join("");
		}
		this.comments = !!e.comments, this._literalClosingPos = 0;
	}
	_tokenizeToEnd(e, t) {
		let n = this._input, r = 0, i = this._linePosition + n.length;
		for (;;) {
			for (;;) {
				let e = n.charCodeAt(r), o = 0;
				if (e === z || e === B) {
					let t = n.charCodeAt(r + 1);
					o = t === z || t === B ? U(this._whitespace, n, r)[0].length : 1, e = n.charCodeAt(r + o);
				}
				if (e === At) {
					let e = U(this._commentLine, n, r);
					if (e) {
						let s = e[0].length;
						if (!t && r + s === n.length && n.charCodeAt(n.length - 1) === V) return this._suspend(n, r, i);
						this.comments && a(e[1], this._line, i - (n.length - r) + o), r += s, i = n.length - r + e[2].length, this._line++;
					} else {
						if (r += o, !t) return this._suspend(n, r, i);
						this.comments && a(n.slice(r + 1), this._line, i - (n.length - r)), r = n.length;
						break;
					}
				} else if (e === kt || e === V) {
					if (!t && e === V && r + o + 1 === n.length) return this._suspend(n, r, i);
					o += e === V && n.charCodeAt(r + o + 1) === kt ? 2 : 1;
					let a = 0, s = n.charCodeAt(r + o);
					if (s === z || s === B) {
						let e = n.charCodeAt(r + o + 1);
						a = e === z || e === B ? U(this._whitespace, n, r + o)[0].length : 1;
					}
					r += o + a, i = n.length - r + a, this._line++;
				} else {
					r += o;
					break;
				}
			}
			if (r >= n.length) return t && this._previousMarker === "^^" ? s(this, n, r) : (this._linePosition = i, t ? (o("eof", "", "", this._line, i, 0), this._input = null) : this._input = "");
			let c = this._line, l = n[r], u = "", d = "", f = "", p = null, m = 0, h = 0, g = 0, _ = !1, v = !1;
			switch (l) {
				case "^":
					if (this._previousMarker === "^^") return s(this, n, r);
					if (n.length - r < 3) break;
					if (n[r + 1] === "^") {
						if (this._previousMarker = "^^", r += 2, n[r] !== "<") {
							if (cn(n.charCodeAt(r))) continue;
							_ = !0;
							break;
						}
					} else {
						this._n3Mode && (m = 1, u = "^");
						break;
					}
				case "<":
					if (p = U(this._unescapedIri, n, r)) u = "IRI", d = p[1], h = p[1].length + 2;
					else if (p = U(this._iri, n, r)) {
						if (d = this._unescape(p[1], Vt), d === null || Ut.test(d)) return s(this, n, r);
						u = "IRI", h = p[1].length + 2;
					} else n.length - r > 2 && n[r + 1] === "<" && n[r + 2] === "(" ? (u = "<<(", m = 3) : !this._lineMode && n.length - r > (t ? 1 : 2) && n[r + 1] === "<" ? (u = "<<", m = 2) : this._n3Mode && n.length - r > 1 && n[r + 1] === "=" ? (m = 2, this._isImpliedBy ? (u = "abbreviation", d = "<") : (u = "inverse", d = ">")) : this._n3Mode && n.length - r > 1 && n[r + 1] === "-" && (u = "inversePredicate", m = 2);
					break;
				case ">":
					n.length - r > 1 && n[r + 1] === ">" && (u = ">>", m = 2);
					break;
				case "_":
					((p = U(this._blank, n, r)) || t && (p = sn(this._blank, n, r))) && (u = "blank", f = "_", d = p[1], h = p[1].length + 2);
					break;
				case "\"":
					if (p = U(this._simpleQuotedString, n, r)) d = p[1];
					else if ({value: d, matchLength: m, finalLineLength: g, tripleQuoted: v} = this._parseLiteral(n, r), d === null) return s(this, n, r);
					(p !== null || m !== 0) && (u = "literal", this._literalClosingPos = 0);
					break;
				case "'":
					if (!this._lineMode) {
						if (p = U(this._simpleApostropheString, n, r)) d = p[1];
						else if ({value: d, matchLength: m, finalLineLength: g, tripleQuoted: v} = this._parseLiteral(n, r), d === null) return s(this, n, r);
						(p !== null || m !== 0) && (u = "literal", this._literalClosingPos = 0);
					}
					break;
				case "?":
					this._n3Mode && (p = U(this._variable, n, r)) && (u = "var", d = p[0]);
					break;
				case "@":
					if (this._previousMarker === "literal" && (p = U(this._langcode, n, r)) && p[1] !== "version") {
						let e = r + p[0].length;
						!t && n[e] === "-" && n[e + 1] !== "-" ? p = null : (u = "langcode", d = p[1]);
					} else (p = U(this._atKeyword, n, r)) && (u = p[0]);
					break;
				case ".": if (n.length - r === 1 ? t : n[r + 1] < "0" || n[r + 1] > "9") {
					u = ".", m = 1;
					break;
				}
				case "0":
				case "1":
				case "2":
				case "3":
				case "4":
				case "5":
				case "6":
				case "7":
				case "8":
				case "9":
				case "+":
				case "-":
					if (n[r + 1] === "-") {
						this._previousMarker === "langcode" && (n.startsWith("--ltr", r) ? (u = "dircode", d = "ltr", m = 5) : n.startsWith("--rtl", r) && (u = "dircode", d = "rtl", m = 5));
						break;
					}
					(p = U(this._number, n, r) || t && (p = sn(this._number, n, r))) && (u = "literal", d = p[0], f = typeof p[1] == "string" ? Ot.double : typeof p[2] == "string" ? Ot.decimal : Ot.integer);
					break;
				case "B":
				case "b":
				case "p":
				case "P":
				case "G":
				case "g":
				case "V":
				case "v":
					(p = U(this._keyword, n, r)) ? u = p[0].toUpperCase() : _ = !0;
					break;
				case "f":
				case "t":
					on(this._boolean, n, r) ? (u = "literal", d = l === "t" ? "true" : "false", f = Ot.boolean, m = d.length) : _ = !0;
					break;
				case "a":
					on(this._shortPredicates, n, r) ? (u = "abbreviation", d = "a", m = 1) : _ = !0;
					break;
				case "h":
				case "o":
					this._n3Mode && (p = this._matchN3Verb(n, r, t)) ? u = p[0] : _ = !0;
					break;
				case "i":
					this._n3Mode && on(this._n3Id, n, r) ? (u = "id", m = 2) : this._n3Mode && (p = this._matchN3Verb(n, r, t)) ? u = p[0] : _ = !0;
					break;
				case "=":
					this._n3Mode && n.length - r > 1 && (u = "abbreviation", n[r + 1] === ">" ? (m = 2, d = ">") : (m = 1, d = "="));
					break;
				case "!": if (!this._n3Mode) break;
				case ")":
					if (!t && (n.length - r === 1 || n.length - r === 2 && n[r + 1] === ">")) break;
					if (n.length - r > 2 && n[r + 1] === ">" && n[r + 2] === ">") {
						u = ")>>", m = 3;
						break;
					}
				case ",":
				case ";":
				case "[":
				case "]":
				case "(":
				case "}":
				case "~":
					this._lineMode || (m = 1, u = l);
					break;
				case "{":
					!this._lineMode && n.length - r >= 2 && (n[r + 1] === "|" ? (u = "{|", m = 2) : (u = l, m = 1));
					break;
				case "|":
					n.length - r >= 2 && n[r + 1] === "}" && (u = "|}", m = 2);
					break;
				default: _ = !0;
			}
			if (_) {
				let e;
				if ((this._previousMarker === "@prefix" || this._previousMarker === "PREFIX") && n.charCodeAt(e = Qt(n, r)) === Mt && e + 1 < n.length && (n[e + 1] === "#" || n[e + 1] === "<" || Lt(n.charCodeAt(e + 1)))) u = "prefix", d = n.slice(r, e), m = e + 1 - r;
				else if (this._directive !== null && this._directiveStarts.includes(l) && ((p = U(this._directive, n, r)) || t && n.length - r <= this._directiveMaxLength && (p = sn(this._directive, n, r)))) u = p[0].toUpperCase();
				else if (!this._lineMode && (e = en(n, r, t)) >= 0) {
					let t = n.indexOf(":", r);
					u = "prefixed", f = n.slice(r, t), d = this._unescape(n.slice(t + 1, e), Ht), m = e - r;
				}
			}
			if (this._previousMarker === "^^") switch (u) {
				case "prefixed":
					u = "type";
					break;
				case "IRI":
					u = "typeIRI";
					break;
				default: u = "";
			}
			if (!u) return t || !n.startsWith("'''", r) && !n.startsWith("\"\"\"", r) && /\n|\r/.test(n.slice(r)) ? s(this, n, r) : this._suspend(n, r, i);
			let y = m || p[0].length, b = i - (n.length - r), x;
			g ? (x = {
				type: u,
				value: d,
				prefix: f,
				line: c,
				start: b,
				end: g,
				endLine: this._line,
				tripleQuoted: v
			}, e(null, x)) : v ? (x = {
				type: u,
				value: d,
				prefix: f,
				line: c,
				start: b,
				end: b + y,
				tripleQuoted: v
			}, e(null, x)) : x = o(u, d, f, c, b, h || y), this.previousToken = x, this._previousMarker = u === "literal" && (this._previousMarker === "VERSION" || this._previousMarker === "@version") ? "version" : u, r = Math.min(r + y, n.length), g && (i = n.length - r + g);
		}
		function a(t, n, r) {
			e(null, {
				type: "comment",
				value: t,
				prefix: "",
				line: n,
				start: r,
				end: r + t.length + 1
			});
		}
		function o(t, n, r, i, a, o) {
			let s = {
				type: t,
				value: n,
				prefix: r,
				line: i,
				start: a,
				end: a + o
			};
			return e(null, s), s;
		}
		function s(t, n, r) {
			e(t._syntaxError(U(an, n, r)[0]));
		}
	}
	_suspend(e, t, n) {
		return this._linePosition = n - (e.length - t), this._input = e.slice(t);
	}
	_matchN3Verb(e, t, n) {
		let r = U(this._n3Verb, e, t);
		if (!r) return null;
		let i = e[t + r[0].length];
		return i !== "-" && i !== "_" && (i < "0" || i > "9") && i !== " " && i !== "﻿" ? r : en(e, t, !0) >= 0 || !n && Qt(e, t) === e.length ? null : r;
	}
	_unescape(e, t) {
		let n = e.indexOf("\\");
		if (n < 0) return e;
		let r = "", i = 0;
		for (; n >= 0 && n + 1 < e.length;) {
			let a = e[n + 1], o = n + 2, s;
			if (a === "u" || a === "U") {
				if (o += a === "u" ? 4 : 8, o > e.length) return null;
				let t = 0;
				for (let r = n + 2; r < o; r++) {
					let n = e.charCodeAt(r);
					if (n >= 48 && n <= 57) n -= 48;
					else if (n >= 65 && n <= 70) n -= 55;
					else if (n >= 97 && n <= 102) n -= 87;
					else return null;
					t = t * 16 + n;
				}
				if (!tn(t)) return null;
				s = String.fromCodePoint(t);
			} else {
				if (!(a in t)) return null;
				s = t[a];
			}
			r += e.slice(i, n) + s, i = o, n = e.indexOf("\\", i);
		}
		return r + e.slice(i);
	}
	_parseLiteral(e, t) {
		if (e.length - t >= 3) {
			let n = e[t], r = e[t + 1] === n && e[t + 2] === n ? 3 : 1, i = n;
			r === 3 && (i = n === "\"" ? "\"\"\"" : "'''");
			let a = t + Math.max(this._literalClosingPos, r);
			for (; (a = e.indexOf(i, a)) > t;) {
				let n = 0;
				for (; e[a - n - 1] === "\\";) n++;
				if (n % 2 == 0) {
					let n = e.substring(t + r, a), i = n.split(/\r\n|\r|\n/), o = i.length - 1, s = a - t + r;
					if (r === 1 && o !== 0 || r === 3 && this._lineMode) break;
					this._line += o;
					let c = o === 0 ? 0 : i[i.length - 1].length + r;
					return {
						value: this._unescape(n, Vt),
						matchLength: s,
						finalLineLength: c,
						tripleQuoted: r === 3
					};
				}
				a++;
			}
			this._literalClosingPos = e.length - t - r + 1;
		}
		return {
			value: "",
			matchLength: 0,
			finalLineLength: 0,
			tripleQuoted: !1
		};
	}
	_tryTokenizeToEnd(e, t) {
		let n;
		try {
			this._tokenizeToEnd((t, r) => {
				try {
					return e(t, r);
				} catch (e) {
					throw n = e;
				}
			}, t);
		} catch (t) {
			if (t === n || !(t instanceof RangeError)) throw t;
			e(this._syntaxError(null, `Token too long on line ${this._line}.`));
		}
	}
	_syntaxError(e, t = `Unexpected "${e}" on line ${this._line}.`) {
		this._input = null;
		let n = Error(t);
		return n.context = {
			token: void 0,
			line: this._line,
			previousToken: this.previousToken
		}, n;
	}
	_startTokenization() {
		return this._line = 1, this._linePosition = 0, this._previousMarker = void 0, this.previousToken = void 0, this._literalClosingPos = 0, this._input = void 0, this._tokenization = {};
	}
	_tokenizeString(e, t) {
		this._startTokenization(), this._input = this._readStartingBom(e), this._tryTokenizeToEnd(t, !0);
	}
	_readStartingBom(e) {
		return e.startsWith("﻿") ? (this._linePosition = 1, e.slice(1)) : e;
	}
	tokenize(e, t) {
		let n = this._startTokenization();
		if (typeof e == "string") {
			if (this._input = this._readStartingBom(e), typeof t == "function") queueMicrotask(() => {
				this._tokenization === n && this._tryTokenizeToEnd(t, !0);
			});
			else {
				let e = [], t;
				if (this._tryTokenizeToEnd((n, r) => n ? t = n : e.push(r), !0), t) throw t;
				return e;
			}
		} else {
			let r, i = 0;
			typeof e.setEncoding == "function" && e.setEncoding("utf8"), e.on("data", (e) => {
				if (this._tokenization === n && this._input !== null && e.length !== 0) {
					if (typeof e != "string" && (r ||= new TextDecoder("utf-8", { ignoreBOM: !0 }), !(e = r.decode(e, { stream: !0 })))) return;
					this._input === void 0 ? this._input = this._readStartingBom(e) : this._input += e, this._input.length >= i && (this._tryTokenizeToEnd(t, !1), i = this._input !== null && this._input.length > un ? 2 * this._input.length : 0);
				}
			}), e.on("end", () => {
				if (this._tokenization === n && this._input !== null) {
					let e = r ? r.decode() : "";
					e && (this._input = typeof this._input == "string" ? this._input + e : e), typeof this._input == "string" && this._tryTokenizeToEnd(t, !0);
				}
			}), e.on("error", (e) => {
				this._tokenization === n && t(e);
			});
		}
	}
}, { rdf: fn, xsd: W } = R, pn, mn = 0, hn = "<>", gn = {
	namedNode: Sn,
	blankNode: Cn,
	variable: Tn,
	literal: wn,
	defaultGraph: En,
	quad: Dn,
	triple: Dn,
	fromTerm: On,
	fromQuad: kn
}, G = class e {
	constructor(e) {
		this.id = e;
	}
	get value() {
		return this.id;
	}
	equals(t) {
		return t instanceof e ? this.id === t.id && this.termType === t.termType : !!t && this.termType === t.termType && this.value === t.value;
	}
	hashCode() {
		return 0;
	}
	toJSON() {
		return {
			termType: this.termType,
			value: this.value
		};
	}
}, _n = class extends G {
	constructor(e) {
		e === "" ? (super(hn), Object.defineProperty(this, "value", { value: "" })) : super(e);
	}
	get termType() {
		return "NamedNode";
	}
}, vn = class e extends G {
	constructor(e) {
		super(e);
	}
	get termType() {
		return "Literal";
	}
	get value() {
		return this.id.substring(1, this.id.lastIndexOf("\""));
	}
	get language() {
		let e = this.id, t = e.lastIndexOf("\"") + 1, n = e.lastIndexOf("--");
		return t < e.length && e[t++] === "@" ? (n > t ? e.substr(0, n) : e).substr(t).toLowerCase() : "";
	}
	get direction() {
		let e = this.id, t = e.lastIndexOf("\""), n = e.lastIndexOf("--");
		return n > t && n + 2 < e.length ? e.substr(n + 2).toLowerCase() : "";
	}
	get datatype() {
		return new _n(this.datatypeString);
	}
	get datatypeString() {
		let e = this.id, t = e.lastIndexOf("\"") + 1, n = t < e.length ? e[t] : "";
		return n === "^" ? e.substr(t + 2) : n === "@" ? e.indexOf("--", t) > 0 ? fn.dirLangString : fn.langString : W.string;
	}
	equals(t) {
		return t instanceof e ? this.id === t.id : !!t && !!t.datatype && this.termType === t.termType && this.value === t.value && this.language === t.language && (this.direction === t.direction || this.direction === "" && !t.direction) && this.datatype.value === t.datatype.value;
	}
	toJSON() {
		return {
			termType: this.termType,
			value: this.value,
			language: this.language,
			direction: this.direction,
			datatype: {
				termType: "NamedNode",
				value: this.datatypeString
			}
		};
	}
}, yn = class extends G {
	constructor(e) {
		super(`_:${e}`);
	}
	get termType() {
		return "BlankNode";
	}
	get value() {
		return this.id.substr(2);
	}
}, bn = class extends G {
	constructor(e) {
		super(`?${e}`);
	}
	get termType() {
		return "Variable";
	}
	get value() {
		return this.id.substr(1);
	}
};
pn = new class extends G {
	constructor() {
		return super(""), pn || this;
	}
	get termType() {
		return "DefaultGraph";
	}
	equals(e) {
		return this === e || !!e && this.termType === e.termType;
	}
}();
var xn = class extends G {
	constructor(e, t, n, r) {
		super(""), this._subject = e, this._predicate = t, this._object = n, this._graph = r || pn;
	}
	get termType() {
		return "Quad";
	}
	get subject() {
		return this._subject;
	}
	get predicate() {
		return this._predicate;
	}
	get object() {
		return this._object;
	}
	get graph() {
		return this._graph;
	}
	toJSON() {
		return {
			termType: this.termType,
			subject: this._subject.toJSON(),
			predicate: this._predicate.toJSON(),
			object: this._object.toJSON(),
			graph: this._graph.toJSON()
		};
	}
	equals(e) {
		return !!e && this._subject.equals(e.subject) && this._predicate.equals(e.predicate) && this._object.equals(e.object) && this._graph.equals(e.graph);
	}
};
function Sn(e) {
	return new _n(e);
}
function Cn(e) {
	return new yn(e || `n3-${mn++}`);
}
function wn(e, t) {
	if (typeof t == "string") return new vn(`"${e}"@${t.toLowerCase()}`);
	if (t !== void 0 && !("termType" in t)) return new vn(`"${e}"@${t.language.toLowerCase()}${t.direction ? `--${t.direction.toLowerCase()}` : ""}`);
	let n = t ? t.value : "";
	return n === "" && (typeof e == "boolean" ? n = W.boolean : typeof e == "number" ? Number.isFinite(e) ? n = Number.isInteger(e) && Math.abs(e) < 1e21 ? W.integer : W.double : (n = W.double, Number.isNaN(e) || (e = e > 0 ? "INF" : "-INF")) : typeof e == "bigint" ? n = W.integer : e instanceof Date && !Number.isNaN(e.getTime()) && (n = W.dateTime, e = e.toISOString())), n === "" || n === W.string ? new vn(`"${e}"`) : new vn(`"${e}"^^${n}`);
}
function Tn(e) {
	return new bn(e);
}
function En() {
	return pn;
}
function Dn(e, t, n, r) {
	return new xn(e, t, n, r);
}
function On(e) {
	if (e instanceof G) return e;
	switch (e.termType) {
		case "NamedNode": return Sn(e.value);
		case "BlankNode": return Cn(e.value);
		case "Variable": return Tn(e.value);
		case "DefaultGraph": return pn;
		case "Literal": return wn(e.value, e.language ? e.direction ? {
			language: e.language,
			direction: e.direction
		} : e.language : e.datatype);
		case "Quad": return kn(e);
		default: throw Error(`Unexpected termType: ${e.termType}`);
	}
}
function kn(e) {
	if (e instanceof xn) return e;
	if (e.termType !== "Quad") throw Error(`Unexpected termType: ${e.termType}`);
	return Dn(On(e.subject), On(e.predicate), On(e.object), On(e.graph));
}
//#endregion
//#region ../../wrybill/node_modules/.pnpm/n3@2.13.9/node_modules/n3/src/N3Parser.js
var An = 0, jn = /(^|\/)\.\.?($|[/#?])/, Mn = /^[^?#]*(?:^|\/)\.\.?(?:$|[/#?])/, Nn = class e {
	constructor(e) {
		this._contextStack = [], this._graph = null, e ||= {}, this._setBase(e.baseIRI), e.factory && Fn(this, e.factory);
		let t = typeof e.format == "string" ? e.format.match(/(?:^|\W)(\w*)$/)[1].toLowerCase() : "", n = /turtle/.test(t), r = /trig/.test(t), i = /triple/.test(t), a = /quad/.test(t), o = this._n3Mode = /n3/.test(t), s = i || a;
		if (this._emitCurrent = this._emit, o && (this._createQuad = this._createQuadInDirection, this._emit = this._emitInDirection, this._emitCurrent = this._emitCurrentInDirection), (this._supportsNamedGraphs = !(n || o)) || (this._readPredicateOrNamedGraph = this._readPredicate), this._supportsQuads = !(n || r || i || o), this._isImpliedBy = e.isImpliedBy, this._implicitEmptyPrefix = !!e.implicitEmptyPrefix, this._emptyFormulaAsTrue = !!e.emptyFormulaAsTrue, s && (this._resolveRelativeIRI = (e) => null), this._blankNodePrefix = typeof e.blankNodePrefix == "string" ? e.blankNodePrefix.replace(/^(?!_:)/, "_:") : "", this._directives = null, e.directives) {
			this._directives = Object.create(null);
			for (let t of e.directives) this._directives[`@${t.toLowerCase()}`] = this._directives[t.toUpperCase()] = t;
		}
		this._lexer = e.lexer || new dn({
			lineMode: s,
			n3: o,
			isImpliedBy: this._isImpliedBy,
			directives: e.directives
		}), this._explicitQuantifiers = !!e.explicitQuantifiers, this._formulaScopedBlankNodes = !!e.formulaScopedBlankNodes, this._parseUnsupportedVersions = !!e.parseUnsupportedVersions, this._version = e.version;
		let c = e.maxTripleTermDepth;
		this._maxTripleTermDepth = c === Infinity || Number.isInteger(c) && c >= 0 ? c : 1024;
	}
	static _resetBlankNodePrefix() {
		An = 0;
	}
	_setBase(e) {
		if (!e) this._base = "", this._basePath = "", this._basePathHasDotSegments = !1;
		else {
			let t = e.indexOf("#");
			t >= 0 && (e = e.substr(0, t)), this._base = e;
			let n = e.indexOf("?"), r = n < 0 ? e : e.substr(0, n);
			this._basePath = e.indexOf("/") < 0 ? e : r.substr(0, r.lastIndexOf("/") + 1);
			let i = e;
			e = e.match(/^(?:([a-z][a-z0-9+.-]*:))?(\/\/[^\/?#]*)?/i), this._baseRoot = e[0], this._baseScheme = e[1], e[2] !== void 0 && (i.length === this._baseRoot.length || i[this._baseRoot.length] === "?") && (this._basePath = `${this._baseRoot}/`), this._basePathHasDotSegments = jn.test(this._basePath);
		}
	}
	_enterTripleTerm(e, t, n, r) {
		return this._tripleTermDepth >= this._maxTripleTermDepth ? (this._error(`Triple terms nested deeper than ${this._maxTripleTermDepth} level${this._maxTripleTermDepth === 1 ? "" : "s"}`, r), !1) : (this._tripleTermDepth++, this._saveContext(e, this._graph, t, n, null), this._graph = null, !0);
	}
	_saveContext(e, t, n, r, i) {
		if (!this._n3Mode) {
			this._contextStack.push({
				type: e,
				subject: n,
				predicate: r,
				object: i,
				graph: t
			});
			return;
		}
		let a = {
			type: e,
			subject: n,
			predicate: r,
			object: i,
			graph: t,
			inverse: this._inversePredicate,
			expectOf: this._expectOf,
			blankPrefix: this._prefixes._,
			prefixChanges: this._prefixChanges,
			quantifiedChanges: this._quantifiedChanges,
			emptyFormula: this._emptyFormula
		};
		e === "formula" && (a.base = [
			this._base,
			this._basePath,
			this._baseRoot,
			this._baseScheme,
			this._basePathHasDotSegments
		], this._prefixChanges = []), this._contextStack.push(a), this._inversePredicate = !1, this._expectOf = !1, (!this._formulaScopedBlankNodes || e === "formula") && (this._prefixes._ = this._graph ? `${this._graph.value}.` : ".", this._quantifiedChanges = []), e === "formula" && (this._subject = null, this._emptyFormula = !0);
	}
	_restoreContext(e, t) {
		let n = this._contextStack.pop();
		if (!n || n.type !== e) return this._error(`Unexpected ${t.type}`, t);
		this._subject = n.subject, this._predicate = n.predicate, this._object = n.object, this._graph = n.graph, this._n3Mode && (this._inversePredicate = n.inverse, this._expectOf = n.expectOf, e === "formula" && ([this._base, this._basePath, this._baseRoot, this._baseScheme, this._basePathHasDotSegments] = n.base), this._prefixChanges !== n.prefixChanges && (Pn(this._prefixes, this._prefixChanges), this._prefixChanges = n.prefixChanges), this._prefixes._ = n.blankPrefix, this._quantifiedChanges !== n.quantifiedChanges && (Pn(this._quantified, this._quantifiedChanges), this._quantifiedChanges = n.quantifiedChanges), this._emptyFormula = n.emptyFormula);
	}
	_readBeforeTopContext(e) {
		return this._version && !this._isValidVersion(this._version) ? this._error(`Detected unsupported version as media type parameter: "${this._version}"`, e) : this._readInTopContext(e);
	}
	_readInTopContext(e) {
		switch (e.type) {
			case "eof": return this._graph === null ? (delete this._prefixes._, this._callback(null, null, this._prefixes)) : this._error("Unclosed graph", e);
			case "PREFIX": this._sparqlStyle = !0;
			case "@prefix": return this._readPrefix;
			case "BASE": this._sparqlStyle = !0;
			case "@base": return this._readBaseIRI;
			case "VERSION": this._sparqlStyle = !0;
			case "@version": return this._readVersion;
			case "{": if (this._supportsNamedGraphs) return this._graph = "", this._subject = null, this._readSubject;
			case "GRAPH": if (this._supportsNamedGraphs) return this._readNamedGraphLabel;
			default: return this._directives !== null && e.type in this._directives && this._graph === null ? (this._sparqlStyle = e.type[0] !== "@", this._directiveCallback(this._directives[e.type]), this._readDeclarationPunctuation) : this._readSubject(e);
		}
	}
	_readInFormulaContext(e) {
		switch (e.type) {
			case "PREFIX": this._sparqlStyle = !0;
			case "@prefix": return this._readPrefix;
			case "BASE": this._sparqlStyle = !0;
			case "@base": return this._readBaseIRI;
			default: return this._readSubject(e);
		}
	}
	_getStatementReader() {
		let e = this._contextStack[this._contextStack.length - 1];
		return e && e.type === "formula" ? this._readInFormulaContext : this._readInTopContext;
	}
	_readEntity(e, t) {
		let n;
		switch (e.type) {
			case "IRI":
			case "typeIRI":
				let t = this._resolveIRI(e.value);
				if (t === null) return this._error("Invalid IRI", e);
				n = this._factory.namedNode(t);
				break;
			case "type":
			case "prefixed":
				let r = this._prefixes[e.prefix];
				if (r === void 0) return this._error(`Undefined prefix "${e.prefix}:"`, e);
				n = this._factory.namedNode(r + e.value);
				break;
			case "blank":
				n = this._factory.blankNode(this._prefixes[e.prefix] + e.value);
				break;
			case "var":
				n = this._factory.variable(e.value.substr(1));
				break;
			default: return this._error(`Expected entity but got ${e.type}`, e);
		}
		return !t && this._n3Mode && n.id in this._quantified && (n = this._quantified[n.id]), n;
	}
	_readList(e, t, n, r) {
		let i = this._contextStack;
		return (i.length && i[i.length - 1]).type === "<<" ? this._error("Unexpected list in reified triple", e) : (this._saveContext("list", this._graph, t, n, r), this._subject = null, this._readListItem);
	}
	_readSubject(e) {
		switch (this._predicate = null, e.type !== "}" && (this._emptyFormula = !1), e.type) {
			case "[": return this._saveContext("blank", this._graph, this._subject = this._factory.blankNode(), null, null), this._readBlankNodeHead;
			case "(": return this._readList(e, this.RDF_NIL, null, null);
			case "{": return this._n3Mode ? (this._saveContext("formula", this._graph, this._graph = this._factory.blankNode(), null, null), this._readInFormulaContext) : this._error("Unexpected graph", e);
			case "}": return this._readPunctuation(e);
			case "@forSome": return this._n3Mode ? (this._subject = null, this._predicate = this.N3_FORSOME, this._quantifier = "blankNode", this._readQuantifierList) : this._error("Unexpected \"@forSome\"", e);
			case "@forAll": return this._n3Mode ? (this._subject = null, this._predicate = this.N3_FORALL, this._quantifier = "variable", this._readQuantifierList) : this._error("Unexpected \"@forAll\"", e);
			case "literal": return this._n3Mode ? e.prefix.length === 0 ? (this._literalValue = e.value, this._completeSubjectLiteral) : (this._subject = this._factory.literal(e.value, this._factory.namedNode(e.prefix)), this._getPathReader(this._readPredicateOrNamedGraph)) : this._error("Unexpected literal", e);
			case "<<(": return this._n3Mode ? this._enterTripleTerm("<<(", null, null, e) && this._readSubject : this._error("Disallowed triple term as subject", e);
			case "<<": return this._enterTripleTerm("<<", null, null, e) && this._readSubject;
			default:
				if ((this._subject = this._readEntity(e)) === void 0) return;
				if (this._n3Mode) return this._getPathReader(this._readPredicateOrNamedGraph);
		}
		return this._readPredicateOrNamedGraph;
	}
	_readPredicate(e) {
		let t = e.type, n = !1;
		switch (t) {
			case "inverse": this._inversePredicate = !0;
			case "abbreviation":
				this._predicate = this.ABBREVIATIONS[e.value];
				break;
			case "has": return this._readPredicateAfterVerb;
			case "is": return this._inversePredicate = !0, this._expectOf = !0, this._readPredicateAfterVerb;
			case "inversePredicate": return this._inversePredicate = !0, this._readPredicateAfterVerb;
			case "|}": return this._subject = null, this._readAnnotationBlockPunctuation(e);
			case ".":
			case "]":
			case "}": return this._predicate === null && !this._n3Mode ? this._error(`Unexpected ${t}`, e) : (this._subject = null, t === "]" ? this._readBlankNodeTail(e) : this._readPunctuation(e));
			case ";": return this._predicate === null ? this._error("Expected predicate but got ;", e) : this._readPredicate;
			case "literal":
				if (!this._n3Mode) return this._error("Unexpected literal", e);
				if (e.prefix.length === 0) return this._literalValue = e.value, this._completePredicateLiteral;
				this._predicate = this._factory.literal(e.value, this._factory.namedNode(e.prefix)), n = !0;
				break;
			case "(": return this._n3Mode ? this._readList(e, this._subject, this.RDF_NIL, null) : this._error(`Expected entity but got ${t}`, e);
			case "[": return this._n3Mode ? (this._saveContext("blank", this._graph, this._subject, this._subject = this._factory.blankNode(), null), this._readBlankNodeHead) : this._error("Disallowed blank node as predicate", e);
			case "{": return this._n3Mode ? (this._saveContext("formula", this._graph, this._subject, this._graph = this._factory.blankNode(), null), this._readSubject) : this._readEntity(e);
			case "blank": if (!this._n3Mode) return this._error("Disallowed blank node as predicate", e);
			default:
				if ((this._predicate = this._readEntity(e)) === void 0) return;
				n = this._n3Mode;
		}
		return this._validAnnotation = !0, n ? this._getPathReader(this._readObject, "predicate") : this._readObject;
	}
	_readPredicateAfterVerb(e) {
		return e.type === "has" || e.type === "is" || e.type === "of" || e.type === "inversePredicate" ? this._error(`Expected expression but got ${e.type}`, e) : this._readPredicate(e);
	}
	_readObject(e) {
		if (this._expectOf) return e.type === "of" ? (this._expectOf = !1, this._readObject) : this._error(`Expected of but got ${e.type}`, e);
		switch (e.type) {
			case "literal":
				if (e.prefix.length === 0) return this._literalValue = e.value, this._readDataTypeOrLang;
				if (this._object = this._factory.literal(e.value, this._factory.namedNode(e.prefix)), this._n3Mode) return this._getPathReader(this._getContextEndReader());
				break;
			case "[": return this._saveContext("blank", this._graph, this._subject, this._predicate, this._subject = this._factory.blankNode()), this._readBlankNodeHead;
			case "(": return this._readList(e, this._subject, this._predicate, this.RDF_NIL);
			case "{": return this._n3Mode ? (this._saveContext("formula", this._graph, this._subject, this._predicate, this._graph = this._factory.blankNode()), this._readInFormulaContext) : this._error("Unexpected graph", e);
			case "<<(": return this._enterTripleTerm("<<(", this._subject, this._predicate, e) && this._readSubject;
			case "<<": return this._enterTripleTerm("<<", this._subject, this._predicate, e) && this._readSubject;
			default:
				if ((this._object = this._readEntity(e)) === void 0) return;
				if (this._n3Mode) return this._getPathReader(this._getContextEndReader());
		}
		return this._getContextEndReader();
	}
	_readPredicateOrNamedGraph(e) {
		return e.type === "{" ? this._readGraph(e) : this._readPredicate(e);
	}
	_readGraph(e) {
		return e.type === "{" ? (this._graph = this._subject, this._subject = null, this._readSubject) : this._error(`Expected graph but got ${e.type}`, e);
	}
	_readBlankNodeHead(e) {
		if (e.type === "]") return this._subject = null, this._readBlankNodeTail(e);
		{
			let t = this._contextStack;
			return (t.length > 1 && t[t.length - 2]).type === "<<" ? this._error("Unexpected compound blank node expression in reified triple", e) : e.type === "id" ? this._readIriPropertyListId : (this._predicate = null, this._readPredicate(e));
		}
	}
	_readIriPropertyListId(e) {
		let t = this._readEntity(e);
		if (t === void 0) return;
		if (t.termType !== "NamedNode") return this._error(`Expected IRI after id but got ${e.type}`, e);
		let n = this._subject;
		this._subject = t;
		let r = this._contextStack[this._contextStack.length - 1];
		return r.subject === n && (r.subject = t), r.predicate === n && (r.predicate = t), r.object === n && (r.object = t), this._predicate = null, this._readIriPropertyListPredicate;
	}
	_readIriPropertyListPredicate(e) {
		return e.type === ";" || e.type === "]" || e.type === "." || e.type === "}" ? this._error(`Expected predicate but got ${e.type}`, e) : this._readPredicate(e);
	}
	_readBlankNodeTail(e) {
		if (e.type !== "]") return this._readBlankNodePunctuation(e);
		this._subject !== null && this._emitCurrent(this._subject, this._predicate, this._object, this._graph);
		let t = this._predicate === null;
		return this._restoreContext("blank", e), this._object === null ? this._predicate === null ? t ? this._readPredicateOrNamedGraph : this._readPredicateAfterBlank : this._getPathReader(this._readObject, "predicate") : this._getContextEndReader();
	}
	_readPredicateAfterBlank(e) {
		switch (e.type) {
			case ".":
			case "}": return this._subject = null, this._readPunctuation(e);
			default: return this._readPredicate(e);
		}
	}
	_readListItem(e) {
		let t = null, n = null, r = this._readListItem, i = this._subject, a = this._contextStack, o = a[a.length - 1];
		switch (e.type) {
			case "[":
				this._saveContext("blank", this._graph, n = this._factory.blankNode(), this.RDF_FIRST, this._subject = t = this._factory.blankNode()), r = this._readBlankNodeHead;
				break;
			case "(":
				this._saveContext("list", this._graph, n = this._factory.blankNode(), this.RDF_FIRST, this.RDF_NIL), this._subject = null;
				break;
			case ")":
				if (this._restoreContext("list", e), a.length !== 0 && a[a.length - 1].type === "list") {
					if (this._n3Mode) return i !== null && this._emit(i, this.RDF_REST, this.RDF_NIL, this._graph), this._saveContext("item", this._graph, this._subject, this._predicate, this._object), this._subject = this._object, this._predicate = null, this._getPathReader(this._readListItem);
					this._emit(this._subject, this._predicate, this._object, this._graph);
				}
				if (this._predicate === null) {
					if (r = this._n3Mode ? this._getPathReader(this._readPredicate) : this._readPredicate, this._subject === this.RDF_NIL) return r;
				} else if (this._object === null) {
					if (r = this._getPathReader(this._readObject, "predicate"), this._predicate === this.RDF_NIL) return r;
				} else if (r = this._getContextEndReader(), this._n3Mode && (r = this._getPathReader(r)), this._object === this.RDF_NIL) return r;
				n = this.RDF_NIL;
				break;
			case "literal":
				e.prefix.length === 0 ? (this._literalValue = e.value, r = this._readListItemDataTypeOrLang) : (t = this._factory.literal(e.value, this._factory.namedNode(e.prefix)), r = this._getContextEndReader());
				break;
			case "{": return this._n3Mode ? (n = this._factory.blankNode(), t = this._factory.blankNode(), i === null ? o.predicate === null ? o.subject = n : o.object = n : this._emit(i, this.RDF_REST, n, this._graph), this._emit(n, this.RDF_FIRST, t, this._graph), this._saveContext("formula", this._graph, n, this.RDF_FIRST, this._graph = t), this._subject = null, this._readInFormulaContext) : this._error("Unexpected graph", e);
			case "<<(":
			case "<<":
				if (!this._enterTripleTerm(e.type, null, null, e)) return;
				r = this._readSubject;
				break;
			default: if ((t = this._readEntity(e)) === void 0) return;
		}
		if (n === null && (this._subject = n = this._factory.blankNode()), (e.type === "<<" || e.type === "<<(") && (a[a.length - 1].subject = this._subject), i === null ? o.predicate === null ? o.subject = n : o.object === null ? o.predicate = n : o.object = n : this._emit(i, this.RDF_REST, n, this._graph), t !== null) {
			if (this._n3Mode && (e.type === "IRI" || e.type === "prefixed" || e.type === "var" || e.type === "blank" || e.type === "literal")) return this._saveContext("item", this._graph, n, this.RDF_FIRST, t), this._subject = t, this._predicate = null, this._getPathReader(this._readListItem);
			this._emit(n, this.RDF_FIRST, t, this._graph);
		}
		return r;
	}
	_readDataTypeOrLang(e) {
		return this._completeObjectLiteral(e, !1);
	}
	_readListItemDataTypeOrLang(e) {
		return this._completeObjectLiteral(e, !0);
	}
	_completeLiteral(e, t) {
		let n, r = !1;
		switch (e.type) {
			case "type":
			case "typeIRI":
				let i = this._readEntity(e);
				if (i === void 0) return;
				if (i.value === R.rdf.langString || i.value === R.rdf.dirLangString) return this._error("Detected illegal (directional) languaged-tagged string with explicit datatype", e);
				n = this._factory.literal(this._literalValue, i), e = null;
				break;
			case "langcode":
				if (e.value.split("-").some((e) => e.length > 8)) return this._error("Detected language tag with subtag longer than 8 characters", e);
				n = this._factory.literal(this._literalValue, e.value), this._literalLanguage = e.value, e = null, this._literalComponent = t, r = !0;
				break;
			default: n = this._factory.literal(this._literalValue);
		}
		return {
			token: e,
			literal: n,
			readCb: r
		};
	}
	_readDirCode(e) {
		let t = this._literalComponent, n = this._literalListItem;
		if (e.type === "dircode") {
			let n = this._factory.literal(this._literalValue, {
				language: this._literalLanguage,
				direction: e.value
			});
			t === "subject" ? this._subject = n : t === "predicate" ? this._predicate = n : this._object = n, this._literalLanguage = void 0, e = null;
		}
		if (t === "subject" || t === "predicate") {
			let n = t === "subject" ? this._readPredicateOrNamedGraph : this._readObject;
			return this._getPathEndReader(e, n, t) || n.call(this, e);
		}
		return this._completeObjectLiteralPost(e, n);
	}
	_completeTermLiteral(e, t) {
		let n = this._completeLiteral(e, t);
		if (!n) return;
		let r;
		return t === "subject" ? (this._subject = n.literal, r = this._readPredicateOrNamedGraph) : (this._predicate = n.literal, this._validAnnotation = !0, r = this._readObject), n.readCb ? (this._literalListItem = !1, this._readDirCode) : this._getPathEndReader(n.token, r, t) || r.call(this, n.token);
	}
	_completeSubjectLiteral(e) {
		return this._completeTermLiteral(e, "subject");
	}
	_completePredicateLiteral(e) {
		return this._completeTermLiteral(e, "predicate");
	}
	_completeObjectLiteral(e, t) {
		let n = this._completeLiteral(e, "object");
		if (n) return this._object = n.literal, n.readCb ? (this._literalListItem = t, this._readDirCode) : this._completeObjectLiteralPost(n.token, t);
	}
	_completeObjectLiteralPost(e, t) {
		return this._n3Mode && (e === null || e.type === "!" || e.type === "^") ? t ? (this._saveContext("item", this._graph, this._subject, this.RDF_FIRST, this._object), this._subject = this._object, this._predicate = null, this._getPathEndReader(e, this._readListItem)) : this._getPathEndReader(e, this._getContextEndReader()) : (t && this._emit(this._subject, this.RDF_FIRST, this._object, this._graph), e === null ? this._getContextEndReader() : (this._readCallback = this._getContextEndReader(), this._readCallback(e)));
	}
	_readFormulaTail(e) {
		if (e.type !== "}") return this._readPunctuation(e);
		this._subject !== null && this._emitCurrent(this._subject, this._predicate, this._object, this._graph);
		let t = this._graph, n = this._emptyFormula;
		return this._restoreContext("formula", e), n && this._emptyFormulaAsTrue && (this._subject === t ? this._subject = this.N3_TRUE : this._predicate === t ? this._predicate = this.N3_TRUE : this._object = this.N3_TRUE), this._object === null ? this._predicate === null ? this._getPathReader(this._readPredicate, "subject") : this._getPathReader(this._readObject, "predicate") : this._getPathReader(this._getContextEndReader(), "object");
	}
	_readPunctuation(e) {
		let t, n = this._graph, r = this._subject, i = this._inversePredicate;
		switch (e.type) {
			case "}":
				if (this._graph === null) return this._error("Unexpected graph closing", e);
				if (this._n3Mode) return this._readFormulaTail(e);
				this._graph = null;
			case ".":
				this._subject = null, this._tripleTerm = null, t = this._getStatementReader(), i && (this._inversePredicate = !1);
				break;
			case ";":
				i && (this._inversePredicate = !1), t = this._readPredicate;
				break;
			case ",":
				t = this._readObject;
				break;
			case "~":
			case "{|": return this._readAnnotationStart(e);
			case "|}": return this._error("Unexpected annotation syntax closing", e);
			default:
				if (this._supportsQuads && this._graph === null && (n = this._readEntity(e)) !== void 0) {
					t = this._readQuadPunctuation;
					break;
				}
				return this._error(`Expected punctuation to follow "${this._object.id}"`, e);
		}
		if (r !== null) {
			let e = this._predicate, t = this._object;
			this._emit(r, e, t, n, i);
		}
		return t;
	}
	_readBlankNodePunctuation(e) {
		let t, n = !1;
		switch (e.type) {
			case ";":
				n = this._inversePredicate, t = this._readPredicate;
				break;
			case ",":
				t = this._readObject;
				break;
			case "~":
			case "{|": return this._readAnnotationStart(e);
			case "|}": return this._error("Unexpected annotation syntax closing", e);
			default: return this._error(`Expected punctuation to follow "${this._object.id}"`, e);
		}
		return this._emitCurrent(this._subject, this._predicate, this._object, this._graph), n && (this._inversePredicate = !1), t;
	}
	_readQuadPunctuation(e) {
		return e.type === "." ? this._readInTopContext : this._error("Expected dot to follow quad", e);
	}
	_readPrefix(e) {
		return e.type === "prefix" ? (this._prefix = e.value, this._readPrefixIRI) : this._error("Expected prefix to follow @prefix", e);
	}
	_readPrefixIRI(e) {
		if (e.type !== "IRI") return this._error(`Expected IRI to follow prefix "${this._prefix}:"`, e);
		let t = this._readEntity(e);
		return this._prefixChanges !== null && this._prefixChanges.push(this._prefix, this._prefixes[this._prefix]), this._prefixes[this._prefix] = t.value, this._prefixCallback(this._prefix, t), this._readDeclarationPunctuation;
	}
	_readBaseIRI(e) {
		let t = e.type === "IRI" && this._resolveIRI(e.value);
		return t ? (this._setBase(t), this._readDeclarationPunctuation) : this._error("Expected valid IRI to follow base declaration", e);
	}
	_isValidVersion(t) {
		return this._parseUnsupportedVersions || e.SUPPORTED_VERSIONS.includes(t);
	}
	_readVersion(e) {
		return e.type === "literal" ? e.prefix !== "" || e.tripleQuoted ? this._error("Version declarations must use single quotes", e) : (this._versionCallback(e.value), this._isValidVersion(e.value) ? this._readDeclarationPunctuation : this._error(`Detected unsupported version: "${e.value}"`, e)) : this._error("Expected literal to follow version declaration", e);
	}
	_readNamedGraphLabel(e) {
		switch (e.type) {
			case "IRI":
			case "blank":
			case "prefixed": return this._readSubject(e), this._readGraph;
			case "[": return this._readNamedGraphBlankLabel;
			default: return this._error("Invalid graph label", e);
		}
	}
	_readNamedGraphBlankLabel(e) {
		return e.type === "]" ? (this._subject = this._factory.blankNode(), this._readGraph) : this._error("Invalid graph label", e);
	}
	_readDeclarationPunctuation(e) {
		return this._sparqlStyle ? (this._sparqlStyle = !1, this._getStatementReader().call(this, e)) : e.type === "." ? this._getStatementReader() : this._error("Expected declaration to end with a dot", e);
	}
	_readQuantifierList(e) {
		let t;
		switch (e.type) {
			case "IRI":
			case "prefixed": if ((t = this._readEntity(e, !0)) !== void 0) break;
			default: return this._error(`Unexpected ${e.type}`, e);
		}
		return this._explicitQuantifiers ? (this._subject === null ? this._emit(this._graph || this.DEFAULTGRAPH, this._predicate, this._subject = this._factory.blankNode(), this.QUANTIFIERS_GRAPH) : this._emit(this._subject, this.RDF_REST, this._subject = this._factory.blankNode(), this.QUANTIFIERS_GRAPH), this._emit(this._subject, this.RDF_FIRST, t, this.QUANTIFIERS_GRAPH)) : (this._quantifiedChanges !== null && this._quantifiedChanges.push(t.id, this._quantified[t.id]), this._quantified[t.id] = this._factory[this._quantifier](this._factory.blankNode().value)), this._readQuantifierPunctuation;
	}
	_readQuantifierPunctuation(e) {
		return e.type === "," ? this._readQuantifierList : (this._explicitQuantifiers && (this._emit(this._subject, this.RDF_REST, this.RDF_NIL, this.QUANTIFIERS_GRAPH), this._subject = null), this._readCallback = this._getContextEndReader(), this._readCallback(e));
	}
	_getPathReader(e, t) {
		return this._afterPath = e, this._pathPosition = t || (this._predicate === null ? "subject" : "object"), this._readPath;
	}
	_getPathEndReader(e, t, n) {
		if (e !== null && e.type !== "!" && e.type !== "^") return null;
		let r = this._getPathReader(t, n);
		return e === null ? r : r.call(this, e);
	}
	_readPath(e) {
		switch (e.type) {
			case "!": return this._readForwardPath;
			case "^": return this._readBackwardPath;
			default:
				let t = this._afterPath, n = this._contextStack, r = n.length && n[n.length - 1];
				if (r && r.type === "item") {
					let t = this._subject;
					this._restoreContext("item", e), this._emit(this._subject, this.RDF_FIRST, t, this._graph);
				}
				return this._afterPath = null, this._pathPosition = null, t.call(this, e);
		}
	}
	_readForwardPath(e) {
		let t, n, r = this._factory.blankNode();
		if ((n = this._readEntity(e)) !== void 0) return this._pathPosition === "subject" ? (t = this._subject, this._subject = r) : this._pathPosition === "predicate" ? (t = this._predicate, this._predicate = r) : (t = this._object, this._object = r), this._emit(t, n, r, this._graph), this._readPath;
	}
	_readBackwardPath(e) {
		let t = this._factory.blankNode(), n, r;
		if ((n = this._readEntity(e)) !== void 0) return this._pathPosition === "subject" ? (r = this._subject, this._subject = t) : this._pathPosition === "predicate" ? (r = this._predicate, this._predicate = t) : (r = this._object, this._object = t), this._emit(t, n, r, this._graph), this._readPath;
	}
	_readTripleTermTail(e) {
		if (e.type !== ")>>") return this._error(`Expected )>> but got ${e.type}`, e);
		let t = this._createQuad(this._subject, this._predicate, this._object, this._graph, this._inversePredicate);
		this._restoreContext("<<(", e), this._tripleTermDepth--;
		let n = this._contextStack, r = n.length && n[n.length - 1];
		return r && r.type === "list" ? (this._emit(this._subject, this.RDF_FIRST, t, this._graph), this._getContextEndReader()) : this._subject === null ? (this._subject = t, this._readPredicate) : (this._object = t, this._getContextEndReader());
	}
	_readReifiedTripleTailOrReifier(e) {
		return e.type === "~" ? this._readReifier : this._readReifiedTripleTail(e);
	}
	_readReifiedTripleTail(e) {
		if (e.type !== ">>") return this._error(`Expected >> but got ${e.type}`, e);
		this._tripleTerm = null;
		let t = this._readTripleTerm();
		this._restoreContext("<<", e), this._tripleTermDepth--;
		let n = this._contextStack, r = n.length && n[n.length - 1];
		return r && r.type === "list" ? (this._emit(this._subject, this.RDF_FIRST, t, this._graph), this._getContextEndReader()) : this._subject === null ? (this._subject = t, this._readPredicateOrReifierTripleEnd) : (this._object = t, this._getContextEndReader());
	}
	_readPredicateOrReifierTripleEnd(e) {
		return e.type === "." ? (this._subject = null, this._readPunctuation(e)) : this._readPredicate(e);
	}
	_readReifier(e) {
		return e.type === ">>" ? this._readReifiedTripleTail(e) : (this._reifier = this._readEntity(e), this._readReifiedTripleTail);
	}
	_readAnnotationStart(e) {
		return this._emitCurrent(this._subject, this._predicate, this._object, this._graph), this._tripleTerm = null, this._readAnnotation(e);
	}
	_readAnnotation(e) {
		switch (e.type) {
			case "~": return this._readReifierInAnnotation;
			case "{|": return this._readAnnotationBlockHead(e);
		}
		switch (this._tripleTerm = null, e.type) {
			case ";": return this._inversePredicate = !1, this._readPredicate;
			case ",": return this._readObject;
			default: return this._subject = null, this._getContextEndReader().call(this, e);
		}
	}
	_readReifierInAnnotation(e) {
		switch (e.type) {
			case "IRI":
			case "typeIRI":
			case "type":
			case "prefixed":
			case "blank":
			case "var": return this._reifier = this._readEntity(e), this._readAnnotationBlockOrReifier;
		}
		return this._reifier = this._factory.blankNode(), this._readAnnotationBlockOrReifier(e);
	}
	_readAnnotationBlockOrReifier(e) {
		return e.type === "{|" ? this._readAnnotationBlockHead(e) : (this._readTripleTerm(), this._readAnnotation(e));
	}
	_readAnnotationBlockHead(e) {
		let t = this._readTripleTerm();
		return this._saveContext("annotation", this._graph, this._subject, this._predicate, this._object), this._contextStack[this._contextStack.length - 1].tripleTerm = this._tripleTerm, this._subject = t, this._predicate = this._object = this._tripleTerm = null, this._inversePredicate = !1, this._validAnnotation = !1, this._readPredicate;
	}
	_readAnnotationBlockPunctuation(e) {
		let t = this._contextStack;
		if (e.type === "|}") {
			if (!t.length || t[t.length - 1].type !== "annotation") return this._error("Unexpected annotation syntax closing", e);
			if (!this._validAnnotation) return this._error("Annotation block can not be empty", e);
			this._subject !== null && this._emitCurrent(this._subject, this._predicate, this._object, this._graph);
			let { tripleTerm: n } = t[t.length - 1];
			return this._restoreContext("annotation", e), this._tripleTerm = n, this._readAnnotation;
		}
		return this._readBlankNodePunctuation(e);
	}
	_readTripleTerm() {
		let e = this._contextStack, t = e.length && e[e.length - 1], n = t ? t.graph : void 0, r = this._reifier || this._factory.blankNode();
		return this._reifier = null, this._tripleTerm = this._tripleTerm || this._createQuad(this._subject, this._predicate, this._object, null, this._inversePredicate), this._emit(r, this.RDF_REIFIES, this._tripleTerm, n || this._graph || this.DEFAULTGRAPH), r;
	}
	_getContextEndReader() {
		let e = this._contextStack;
		if (!e.length) return this._readPunctuation;
		switch (e[e.length - 1].type) {
			case "blank": return this._readBlankNodeTail;
			case "list": return this._readListItem;
			case "formula": return this._readFormulaTail;
			case "<<(": return this._readTripleTermTail;
			case "<<": return this._readReifiedTripleTailOrReifier;
			case "annotation": return this._readAnnotationBlockPunctuation;
		}
	}
	_createQuad(e, t, n, r) {
		return this._factory.quad(e, t, n, r || this.DEFAULTGRAPH);
	}
	_createQuadInDirection(e, t, n, r, i) {
		return i ? this._factory.quad(n, t, e, r || this.DEFAULTGRAPH) : this._factory.quad(e, t, n, r || this.DEFAULTGRAPH);
	}
	_emitInDirection(e, t, n, r, i) {
		this._callback(null, this._createQuad(e, t, n, r, i));
	}
	_emitCurrentInDirection(e, t, n, r) {
		this._callback(null, this._createQuad(e, t, n, r, this._inversePredicate));
	}
	_emit(e, t, n, r) {
		this._callback(null, this._factory.quad(e, t, n, r || this.DEFAULTGRAPH));
	}
	_error(e, t) {
		let n = ` on line ${t.line}.`;
		e.length + n.length > 200 && (e = `${e.slice(0, 199 - n.length)}…`);
		let r = /* @__PURE__ */ Error(`${e}${n}`);
		r.context = {
			token: t,
			line: t.line,
			previousToken: this._lexer.previousToken
		}, this._callback(r), this._callback = K;
	}
	_resolveIRI(e) {
		return /^[a-z][a-z0-9+.-]*:/i.test(e) ? e : this._resolveRelativeIRI(e);
	}
	_resolveRelativeIRI(e) {
		if (!e.length) return this._base;
		switch (e[0]) {
			case "#": return this._base + e;
			case "?": {
				let t = this._base.indexOf("?");
				return (t < 0 ? this._base : this._base.substr(0, t)) + e;
			}
			case "/": return e[1] === "/" ? this._baseScheme ? this._removeDotSegments(this._baseScheme + e) : this._removeDotSegments(`:${e}`).substr(1) : this._baseRoot + this._removeDotSegments(e);
			default: return /^[^/:]*:/.test(e) ? null : this._basePathHasDotSegments || Mn.test(e) ? this._removeDotSegments(this._basePath + e) : this._basePath + e;
		}
	}
	_removeDotSegments(e) {
		if (!jn.test(e)) return e;
		let t = e.length, n = "", r = -1, i = -1, a = 0, o = "/";
		for (; r < t;) {
			switch (o) {
				case ":":
					if (i < 0 && e[++r] === "/" && e[++r] === "/") for (; (i = r + 1) < t && e[i] !== "/" && e[i] !== "?" && e[i] !== "#";) r = i;
					break;
				case "?":
				case "#":
					r = t;
					break;
				case "/": if (e[r + 1] === ".") switch (o = e[++r + 1], o) {
					case "/":
						n += e.substring(a, r - 1), a = r + 1;
						break;
					case void 0:
					case "?":
					case "#": return n + e.substring(a, r) + e.substr(r + 1);
					case ".": if (o = e[++r + 1], o === void 0 || o === "/" || o === "?" || o === "#") {
						if (n += e.substring(a, r - 2), (a = n.lastIndexOf("/")) >= i && (n = n.substr(0, a)), o !== "/") return `${n}/${e.substr(r + 1)}`;
						a = r + 1;
					}
				}
			}
			o = e[++r];
		}
		return n + e.substring(a);
	}
	parse(e, t, n, r) {
		let i, a, o, s, c, l, u;
		t && (t.onQuad || t.onPrefix || t.onComment || t.onVersion || t.onDirective || t.onToken || t.onTokenEnd) ? (i = t.onQuad, a = t.onPrefix, o = t.onComment, s = t.onVersion, c = t.onDirective, l = t.onToken, u = t.onTokenEnd) : (i = t, a = n, s = r), this._readCallback = this._readBeforeTopContext, this._contextStack = [], this._graph = this._subject = this._predicate = this._object = null, this._tripleTerm = this._reifier = null, this._sparqlStyle = !1, this._prefixes = Object.create(null), this._prefixes._ = this._blankNodePrefix ? this._blankNodePrefix.substr(2) : `b${An++}_`, this._n3Mode && this._implicitEmptyPrefix && this._base && (this._prefixes[""] = this._resolveIRI("#")), this._prefixCallback = a || K, this._versionCallback = s || K, this._directiveCallback = c || K, this._inversePredicate = !1, this._expectOf = !1, this._quantified = Object.create(null), this._prefixChanges = null, this._quantifiedChanges = null, this._emptyFormula = !1, this._tripleTermDepth = 0;
		let d = (e) => this._readCallback = this._readCallback(e), f = d;
		if ((o || this._lexer.comments) && (this._lexer.comments = !0, f = (e) => e.type === "comment" ? (o && o(e.value), this._readCallback) : d(e)), l || u) {
			let e = f;
			f = (t) => {
				try {
					try {
						return l && l(t), e(t);
					} finally {
						u && u(t);
					}
				} catch (e) {
					throw this._readCallback = null, e;
				}
			};
		}
		if (!i) {
			let t = [], n;
			this._callback = (e, r) => {
				e ? n = e : r && t.push(r);
			};
			let r = this._lexer;
			if (!a && !s && !c && !o && !l && !u && r.tokenize === dn.prototype.tokenize && typeof r._tokenizeString == "function") {
				let t = [
					this._base,
					this._basePath,
					this._baseRoot,
					this._baseScheme
				];
				r._tokenizeString(e, (e, n) => {
					e ? ([this._base, this._basePath, this._baseRoot, this._baseScheme] = t, this._callback(e), this._callback = K) : this._readCallback && f(n);
				});
			} else r.tokenize(e).every(f);
			if (n) throw n;
			return t;
		}
		let p = (e, t) => {
			e === null ? this._readCallback && f(t) : (this._callback(e), this._callback = K);
		};
		this._callback = i, this._lexer.tokenize(e, p);
	}
};
function Pn(e, t) {
	for (let n = t.length - 2; n >= 0; n -= 2) t[n + 1] === void 0 ? delete e[t[n]] : e[t[n]] = t[n + 1];
}
function K() {}
function Fn(e, t) {
	e._factory = t, e.DEFAULTGRAPH = t.defaultGraph(), e.RDF_FIRST = t.namedNode(R.rdf.first), e.RDF_REST = t.namedNode(R.rdf.rest), e.RDF_NIL = t.namedNode(R.rdf.nil), e.RDF_REIFIES = t.namedNode(R.rdf.reifies), e.N3_FORALL = t.namedNode(R.r.forAll), e.N3_FORSOME = t.namedNode(R.r.forSome), e.N3_TRUE = t.literal("true", t.namedNode(R.xsd.boolean)), e.ABBREVIATIONS = {
		a: t.namedNode(R.rdf.type),
		"=": t.namedNode(R.owl.sameAs),
		">": t.namedNode(R.log.implies),
		"<": t.namedNode(R.log.isImpliedBy)
	}, e.QUANTIFIERS_GRAPH = t.namedNode("urn:n3:quantifiers");
}
Nn.SUPPORTED_VERSIONS = [
	"1.2",
	"1.2-basic",
	"1.1"
], Fn(Nn.prototype, gn);
//#endregion
//#region ../../../../../tmp/claude-1000/s/164252618299/scratchpad/wrybill-9f78995/packages/style/src/tokens.ts
var In = {
	bg: "#eceef2",
	canvas: "#f5f6f8",
	grid: "#cdd3db",
	surface: "#ffffff",
	surfaceHover: "#f1f3f6",
	fg: "#151a21",
	muted: "#58626f",
	border: "#dde1e7",
	borderStrong: "#c4cbd4",
	edge: "#7f8a98",
	accent: "#3347c9",
	accentHover: "#2737a8",
	accentSoft: "#e9ecfb",
	onAccent: "#ffffff",
	danger: "#b3261e",
	dangerBg: "#fbe9e7",
	warn: "#8a4b00",
	warnBg: "#fdecc8",
	branches: [
		"#b4442b",
		"#6a45b5",
		"#96690a",
		"#1d7a6b",
		"#1f6f9a",
		"#a03a78",
		"#5d7a1c",
		"#8a5a3c"
	]
}, Ln = {
	bg: "#0d1015",
	canvas: "#12161c",
	grid: "#262d37",
	surface: "#191e26",
	surfaceHover: "#212731",
	fg: "#e6eaf0",
	muted: "#98a3b3",
	border: "#2a313c",
	borderStrong: "#3a4351",
	edge: "#5f6b7b",
	accent: "#8e9cff",
	accentHover: "#a9b4ff",
	accentSoft: "#252b4e",
	onAccent: "#0f1330",
	danger: "#f2948c",
	dangerBg: "#3b1d1b",
	warn: "#f5c56b",
	warnBg: "#3b2c11",
	branches: [
		"#e3806a",
		"#ae98f2",
		"#d9ad45",
		"#5cc4b2",
		"#5fb3dc",
		"#e07ab4",
		"#a6c25a",
		"#cf9a72"
	]
};
({
	sm: {
		light: "0 1px 1px rgba(16, 24, 40, .04), 0 1px 2px rgba(16, 24, 40, .05)",
		dark: "0 1px 2px rgba(0, 0, 0, .35)"
	},
	md: {
		light: "0 1px 2px rgba(16, 24, 40, .06), 0 3px 10px -2px rgba(16, 24, 40, .08)",
		dark: "inset 0 1px 0 rgba(255, 255, 255, .03), 0 1px 2px rgba(0, 0, 0, .4), 0 4px 12px -2px rgba(0, 0, 0, .35)"
	},
	lg: {
		light: "0 2px 4px rgba(16, 24, 40, .05), 0 12px 32px -6px rgba(16, 24, 40, .18)",
		dark: "inset 0 1px 0 rgba(255, 255, 255, .04), 0 2px 4px rgba(0, 0, 0, .4), 0 16px 40px -8px rgba(0, 0, 0, .6)"
	}
}).md;
var Rn = {
	sans: "\"Geist\", system-ui, -apple-system, \"Segoe UI\", sans-serif",
	serif: "\"Geist\", system-ui, -apple-system, \"Segoe UI\", sans-serif",
	mono: "\"Geist Mono\", ui-monospace, \"SFMono-Regular\", Menlo, monospace"
}, q = {
	"2xs": 10.5,
	xs: 11.5,
	sm: 12.5,
	md: 13.5,
	lg: 15,
	xl: 20,
	"2xl": 26,
	"3xl": 34
}, zn = In, Bn = Ln, Vn = (e, t) => t < 0 ? e.fg : e.branches[t % e.branches.length];
function J(e, t, n) {
	let r = [
		1,
		3,
		5
	].map((t) => parseInt(e.slice(t, t + 2), 16)), i = [
		1,
		3,
		5
	].map((e) => parseInt(t.slice(e, e + 2), 16));
	return "#" + r.map((e, t) => Math.round(e * n + i[t] * (1 - n)).toString(16).padStart(2, "0")).join("");
}
var Hn = (e) => Math.min(4 + e * 3, 16) / 100, Un = (e, t, n, r) => e.length * t * (r ? .6 : n >= 600 ? .58 : .55), Wn = Rn.sans.replace(/"/g, "'"), Gn = Rn.serif.replace(/"/g, "'"), Y = Rn.mono.replace(/"/g, "'"), X = (e) => e.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function Z(e, t, n, r, i, a) {
	if (a(e, n, r, i) <= t) return e;
	let o = 0, s = e.length;
	for (; o < s;) {
		let c = o + s + 1 >> 1;
		a(e.slice(0, c) + "…", n, r, i) <= t ? o = c : s = c - 1;
	}
	return e.slice(0, o).trimEnd() + "…";
}
function Kn(e, t, n, r, i) {
	let a = [], o = t.x + 12, s = t.w - 22, c = t.y + 50;
	return e.forEach((l, u) => {
		u > 0 && l.kind !== e[u - 1].kind && (c += 6, a.push(`<line x1="${t.x + 12}" x2="${t.x + t.w - 10}" y1="${c - 3}" y2="${c - 3}" stroke="${r.border}" stroke-dasharray="3 2"/>`));
		let d = c + 10 + 4, f = o;
		l.kind === "individual" && (a.push(`<rect x="${o + 1}" y="${d - 6}" width="5" height="5" fill="${n}" transform="rotate(45 ${o + 3.5} ${d - 3.5})"/>`), f += 13);
		let p = l.kind === "more" || !!l.head.unlabelled, m = p ? q["2xs"] : q.xs, h = Z(l.head.text, s * .58 - (f - o), m, l.kind === "more" ? 600 : 400, p, i);
		a.push(`<text x="${f}" y="${d}" font-size="${m}"${p ? ` font-family="${Y}"` : ""} fill="${l.kind === "restriction" || l.kind === "more" ? r.muted : r.fg}">${X(h)}</text>`);
		let g = l.kind === "property" && l.tail.length ? `→ ${ye(l.tail)}` : ye(l.tail);
		if (g) {
			let e = f + i(h, m, 400, p) + 6;
			a.push(`<text x="${e}" y="${d}" font-size="${q.xs}" fill="${r.muted}">${X(Z(g, o + s - e, q.xs, 400, !1, i))}</text>`);
		}
		c += 20;
	}), a.join("");
}
function qn(e, t, n = {}) {
	let r = n.colors ?? (n.theme === "dark" ? Bn : zn), i = n.measure ?? Un, a = n.margin ?? 24, { boxes: o, visible: s } = t, c = Infinity, l = Infinity, u = -Infinity, d = -Infinity;
	for (let e of s) {
		let t = o.get(e);
		c = Math.min(c, t.x), l = Math.min(l, t.y), u = Math.max(u, t.x + t.w), d = Math.max(d, t.y + t.h);
	}
	let f = u - c + 2 * a, p = d - l + 2 * a, m = [];
	m.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(f)}" height="${Math.ceil(p)}" viewBox="${c - a} ${l - a} ${f} ${p}" font-family="${Wn}">`), m.push(`<title>${X(e.nodes.get(e.root).label)}</title>`), m.push(`<rect x="${c - a}" y="${l - a}" width="${f}" height="${p}" fill="${r.canvas}"/>`);
	let h = Ie(e, t), g = new Map(o);
	for (let [n, r] of o) if (r.shape === "row") {
		let a = e.nodes.get(n), o = a.unlabelled ? i(a.label, q["2xs"], 400, !0) : i(a.label, q.sm, 400, !1);
		g.set(n, {
			...r,
			w: Le(e, t, n, o)
		});
	}
	let _ = {
		tree: `stroke="${r.edge}" stroke-width="1.25"`,
		poly: `stroke="${r.muted}" stroke-width="1.4" stroke-dasharray="6 4"`,
		rel: `stroke="${r.accent}" stroke-width="1.7" stroke-dasharray="0.5 4.5" stroke-linecap="round" opacity="0.8"`
	}, v = (e) => `<path d="${Be(e, g, t.view, t.kinds)}" fill="none" ${_[e.type]}/>`;
	m.push("<g>");
	for (let e of h) e.type === "tree" && m.push(v(e));
	m.push("</g>");
	let y = e.nodes.get(e.root).depth;
	for (let n of e.order) {
		if (!s.has(n)) continue;
		let a = e.nodes.get(n), c = o.get(n), l = n === e.root, u = a.depth - y, d = Vn(r, a.branch), f = a.kids.length > 0 && !s.has(a.kids[0]), p = [];
		if (a.collection) {
			let e = c.shape === "group" ? c.h : 50, t = c.shape === "group" ? 19 : 29;
			m.push(`<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${e}" rx="8" fill="none" stroke="${r.edge}" stroke-dasharray="4 3"/>`), m.push(`<text x="${c.x + 12}" y="${c.y + t}" font-size="${q.sm}" font-family="${Gn}" font-style="italic" fill="${r.muted}">${X(Z(a.label, c.w - 22, q.sm, 400, !1, i))}</text>`);
			continue;
		}
		if (c.shape === "row") {
			let e = c.y + 13;
			p.push(`<rect x="${c.x + 8}" y="${e - 3}" width="6" height="6" rx="1.5" fill="${d}"/>`);
			let t = f ? 30 : 8;
			p.push(a.unlabelled ? `<text x="${c.x + 21}" y="${e + 3.8}" font-size="${q["2xs"]}" font-family="${Y}" fill="${r.muted}">${X(Z(a.label, c.w - 21 - t, q["2xs"], 400, !0, i))}</text>` : `<text x="${c.x + 21}" y="${e + 4.3}" font-size="${q.sm}" fill="${r.fg}">${X(Z(a.label, c.w - 21 - t, q.sm, 400, !1, i))}</text>`), f && p.push(`<text x="${c.x + c.w - 8}" y="${e + 3.8}" font-size="${q["2xs"]}" font-weight="600" font-family="${Y}" fill="${J(d, r.fg, .8)}" text-anchor="end">+${a.kids.length}</text>`), m.push(`<g>${p.join("")}</g>`);
			continue;
		}
		let h = t.view === "nested" && a.rows?.length ? a.rows : void 0, g = l && c.shape === "card" && !a.rows;
		if (c.shape === "box") m.push(l ? `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="10" fill="${r.canvas}" stroke="${r.edge}" stroke-dasharray="4 3"/>` : `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="10" fill="${J(d, r.surface, Hn(u))}" stroke="${J(d, r.border, .26)}"/>`);
		else {
			let e = g ? r.fg : u === 1 ? J(d, r.border, .45) : r.border, n = t.view === "nested" && a.rows ? c.h : 50;
			if (f) for (let e of [6, 3]) m.push(`<rect x="${c.x + e}" y="${c.y + e}" width="${c.w}" height="${n}" rx="8" fill="${r.surface}" stroke="${r.border}"/>`);
			m.push(`<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${n}" rx="8" fill="${g ? r.fg : r.surface}" stroke="${e}"/>`);
		}
		h && p.push(Kn(h, c, d, r, i));
		let _ = g ? r.surface : r.fg, v = g ? J(r.surface, r.fg, .7) : r.muted, b = u <= 1 ? 600 : 500, x = f ? 44 : 10;
		p.push(l ? `<circle cx="${c.x + 16}" cy="${c.y + 25}" r="4" fill="${g ? r.surface : r.fg}"/>` : `<rect x="${c.x + 12}" y="${c.y + 25 - 4}" width="8" height="8" rx="2" fill="${d}"/>`);
		let S = [a.sub, a.note].filter(Boolean).join(" · ");
		if (a.unlabelled) {
			let e = c.w - 29 - x, t = Math.max(1, Math.floor(e / (q["2xs"] * .6))), n = S ? [Z(a.label, e, q["2xs"], 400, !0, i)] : [a.label.slice(0, t), a.label.slice(t)].filter(Boolean);
			n[1] &&= Z(n[1], e, q["2xs"], 400, !0, i);
			let r = S ? 22 : n.length > 1 ? 21 : 29;
			n.forEach((e, t) => p.push(`<text x="${c.x + 29}" y="${c.y + r + t * 13}" font-size="${q["2xs"]}" font-family="${Y}" fill="${v}">${X(e)}</text>`));
		} else p.push(`<text x="${c.x + 29}" y="${c.y + 22}" font-size="${q.md}" font-weight="${b}" fill="${_}">${X(Z(a.label, c.w - 29 - x, q.md, b, !1, i))}</text>`);
		if (p.push(`<text x="${c.x + 29}" y="${c.y + 37}" font-size="${q["2xs"]}" font-family="${Y}" fill="${v}">${X(Z(S, c.w - 29 - x, q["2xs"], 400, !0, i))}</text>`), f) {
			let e = `+${a.kids.length}`, t = e.length * 6.6 + 14, n = c.x + c.w - 8 - t;
			p.push(`<rect x="${n}" y="${c.y + 25 - 11}" width="${t}" height="22" rx="11" fill="${J(d, r.surface, .14)}"/>`), p.push(`<text x="${n + t / 2}" y="${c.y + 25 + 4}" font-size="${q.xs}" font-weight="600" font-family="${Y}" fill="${J(d, r.fg, .8)}" text-anchor="middle">${e}</text>`);
		}
		m.push(`<g>${p.join("")}</g>`);
	}
	m.push("<g>");
	for (let e of h) !e.indirect && (e.type === "poly" || e.type === "rel" && n.showRelated) && m.push(v(e));
	return m.push("</g></svg>"), m.join("\n");
}
//#endregion
//#region ../../wrybill/packages/style/tokens.css?inline
var Jn = "@layer wb.tokens{:root,:host,[data-theme=light]{--wb-sans:\"Geist\", system-ui, -apple-system, \"Segoe UI\", sans-serif;--wb-serif:\"Geist\", system-ui, -apple-system, \"Segoe UI\", sans-serif;--wb-mono:\"Geist Mono\", ui-monospace, \"SFMono-Regular\", Menlo, monospace;--wb-radius-xs:3px;--wb-radius-sm:6px;--wb-radius-md:8px;--wb-radius-lg:10px;--wb-radius-xl:14px;--wb-radius-pill:999px;--wb-weight-heading:600;--wb-text-2xs:10.5px;--wb-text-xs:11.5px;--wb-text-sm:12.5px;--wb-text-md:13.5px;--wb-text-lg:15px;--wb-text-xl:20px;--wb-text-2xl:26px;--wb-text-3xl:34px;--wb-weight-regular:400;--wb-weight-medium:500;--wb-weight-bold:600;--wb-space-1:4px;--wb-space-2:8px;--wb-space-3:12px;--wb-space-4:16px;--wb-space-5:20px;--wb-space-6:24px;--wb-space-8:32px;--wb-space-12:48px;--wb-space-0-5:2px;--wb-space-1-5:6px;--wb-space-2-5:10px;--wb-control-h:30px;--wb-control-h-sm:26px;--wb-dur-fast:.12s;--wb-dur-base:.2s;--wb-dur-slow:.38s;--wb-ease:cubic-bezier(.2, .7, .2, 1);--wb-bg:#eceef2;--wb-canvas:#f5f6f8;--wb-grid:#cdd3db;--wb-surface:#fff;--wb-surface-hover:#f1f3f6;--wb-fg:#151a21;--wb-muted:#58626f;--wb-border:#dde1e7;--wb-border-strong:#c4cbd4;--wb-edge:#7f8a98;--wb-accent:#3347c9;--wb-accent-hover:#2737a8;--wb-accent-soft:#e9ecfb;--wb-on-accent:#fff;--wb-danger:#b3261e;--wb-danger-bg:#fbe9e7;--wb-warn:#8a4b00;--wb-warn-bg:#fdecc8;--wb-b0:#b4442b;--wb-b1:#6a45b5;--wb-b2:#96690a;--wb-b3:#1d7a6b;--wb-b4:#1f6f9a;--wb-b5:#a03a78;--wb-b6:#5d7a1c;--wb-b7:#8a5a3c;--wb-shadow-sm:0 1px 1px #1018280a, 0 1px 2px #1018280d;--wb-shadow:0 1px 2px #1018280f, 0 3px 10px -2px #10182814;--wb-shadow-lg:0 2px 4px #1018280d, 0 12px 32px -6px #1018282e;--lightningcss-light:initial;--lightningcss-dark: ;color-scheme:light}@media (prefers-color-scheme:dark){:root:not([data-theme=light]),:host(:not([theme=light])){--wb-bg:#0d1015;--wb-canvas:#12161c;--wb-grid:#262d37;--wb-surface:#191e26;--wb-surface-hover:#212731;--wb-fg:#e6eaf0;--wb-muted:#98a3b3;--wb-border:#2a313c;--wb-border-strong:#3a4351;--wb-edge:#5f6b7b;--wb-accent:#8e9cff;--wb-accent-hover:#a9b4ff;--wb-accent-soft:#252b4e;--wb-on-accent:#0f1330;--wb-danger:#f2948c;--wb-danger-bg:#3b1d1b;--wb-warn:#f5c56b;--wb-warn-bg:#3b2c11;--wb-b0:#e3806a;--wb-b1:#ae98f2;--wb-b2:#d9ad45;--wb-b3:#5cc4b2;--wb-b4:#5fb3dc;--wb-b5:#e07ab4;--wb-b6:#a6c25a;--wb-b7:#cf9a72;--wb-shadow-sm:0 1px 2px #00000059;--wb-shadow:inset 0 1px 0 #ffffff08, 0 1px 2px #0006, 0 4px 12px -2px #00000059;--wb-shadow-lg:inset 0 1px 0 #ffffff0a, 0 2px 4px #0006, 0 16px 40px -8px #0009;--lightningcss-light: ;--lightningcss-dark:initial;color-scheme:dark}}[data-theme=dark],:host([theme=dark]){--wb-bg:#0d1015;--wb-canvas:#12161c;--wb-grid:#262d37;--wb-surface:#191e26;--wb-surface-hover:#212731;--wb-fg:#e6eaf0;--wb-muted:#98a3b3;--wb-border:#2a313c;--wb-border-strong:#3a4351;--wb-edge:#5f6b7b;--wb-accent:#8e9cff;--wb-accent-hover:#a9b4ff;--wb-accent-soft:#252b4e;--wb-on-accent:#0f1330;--wb-danger:#f2948c;--wb-danger-bg:#3b1d1b;--wb-warn:#f5c56b;--wb-warn-bg:#3b2c11;--wb-b0:#e3806a;--wb-b1:#ae98f2;--wb-b2:#d9ad45;--wb-b3:#5cc4b2;--wb-b4:#5fb3dc;--wb-b5:#e07ab4;--wb-b6:#a6c25a;--wb-b7:#cf9a72;--wb-shadow-sm:0 1px 2px #00000059;--wb-shadow:inset 0 1px 0 #ffffff08, 0 1px 2px #0006, 0 4px 12px -2px #00000059;--wb-shadow-lg:inset 0 1px 0 #ffffff0a, 0 2px 4px #0006, 0 16px 40px -8px #0009;--lightningcss-light: ;--lightningcss-dark:initial;color-scheme:dark}[data-palette=paper],[data-palette=paper] [data-theme=light],[data-palette=paper] wrybill-canvas{--wb-sans:\"IBM Plex Sans\", sans-serif;--wb-serif:\"Newsreader\", Georgia, serif;--wb-mono:\"IBM Plex Mono\", monospace;--wb-radius-xs:2px;--wb-radius-sm:3px;--wb-radius-md:4px;--wb-radius-lg:6px;--wb-radius-xl:8px;--wb-weight-heading:600;--wb-bg:#efebe3;--wb-canvas:#f6f3ec;--wb-grid:#d6cfc0;--wb-surface:#fcfaf6;--wb-surface-hover:#f3efe6;--wb-fg:#1d1b18;--wb-muted:#5f584d;--wb-border:#e2dccf;--wb-border-strong:#cdc4b2;--wb-edge:#958b79;--wb-accent:#8a2b1f;--wb-accent-hover:#6f2117;--wb-accent-soft:#f4e4dd;--wb-on-accent:#fff;--wb-danger:#a3201a;--wb-danger-bg:#f8e6e3;--wb-warn:#7f4a00;--wb-warn-bg:#f6e7c8;--wb-b0:#2f5d8a;--wb-b1:#7a5c1e;--wb-b2:#3f6b45;--wb-b3:#6b4a86;--wb-b4:#2e6b6b;--wb-b5:#8a6040;--wb-b6:#4a4f7a;--wb-b7:#6e6a2a;--wb-shadow-sm:0 0 #0000;--wb-shadow:0 0 #0000;--wb-shadow-lg:0 0 #0000;--lightningcss-light:initial;--lightningcss-dark: ;color-scheme:light}@media (prefers-color-scheme:dark){[data-palette=paper]:not([data-theme=light]),[data-palette=paper]:not([data-theme=light]) wrybill-canvas:not([theme=light]){--wb-bg:#151310;--wb-canvas:#1a1814;--wb-grid:#2e2a24;--wb-surface:#211e19;--wb-surface-hover:#2a2620;--wb-fg:#ece6da;--wb-muted:#a59c8c;--wb-border:#322d26;--wb-border-strong:#45403a;--wb-edge:#776e60;--wb-accent:#e8907c;--wb-accent-hover:#f2ab9a;--wb-accent-soft:#3f2620;--wb-on-accent:#1a0f0c;--wb-danger:#f0968a;--wb-danger-bg:#3a1c18;--wb-warn:#e8c06a;--wb-warn-bg:#3a2d12;--wb-b0:#86b0de;--wb-b1:#d6b46a;--wb-b2:#8cc395;--wb-b3:#b799d6;--wb-b4:#7cc4c4;--wb-b5:#d6a27e;--wb-b6:#a0a6dc;--wb-b7:#c2bd6e;--wb-shadow-sm:0 0 #0000;--wb-shadow:0 0 #0000;--wb-shadow-lg:0 0 #0000;--lightningcss-light: ;--lightningcss-dark:initial;color-scheme:dark}}[data-palette=paper][data-theme=dark],[data-palette=paper] [data-theme=dark],[data-palette=paper] wrybill-canvas[theme=dark]{--wb-bg:#151310;--wb-canvas:#1a1814;--wb-grid:#2e2a24;--wb-surface:#211e19;--wb-surface-hover:#2a2620;--wb-fg:#ece6da;--wb-muted:#a59c8c;--wb-border:#322d26;--wb-border-strong:#45403a;--wb-edge:#776e60;--wb-accent:#e8907c;--wb-accent-hover:#f2ab9a;--wb-accent-soft:#3f2620;--wb-on-accent:#1a0f0c;--wb-danger:#f0968a;--wb-danger-bg:#3a1c18;--wb-warn:#e8c06a;--wb-warn-bg:#3a2d12;--wb-b0:#86b0de;--wb-b1:#d6b46a;--wb-b2:#8cc395;--wb-b3:#b799d6;--wb-b4:#7cc4c4;--wb-b5:#d6a27e;--wb-b6:#a0a6dc;--wb-b7:#c2bd6e;--wb-shadow-sm:0 0 #0000;--wb-shadow:0 0 #0000;--wb-shadow-lg:0 0 #0000;--lightningcss-light: ;--lightningcss-dark:initial;color-scheme:dark}[data-palette=paper] [data-theme=light] wrybill-canvas,[data-palette=paper] wrybill-canvas[theme=light]{--wb-bg:#efebe3;--wb-canvas:#f6f3ec;--wb-grid:#d6cfc0;--wb-surface:#fcfaf6;--wb-surface-hover:#f3efe6;--wb-fg:#1d1b18;--wb-muted:#5f584d;--wb-border:#e2dccf;--wb-border-strong:#cdc4b2;--wb-edge:#958b79;--wb-accent:#8a2b1f;--wb-accent-hover:#6f2117;--wb-accent-soft:#f4e4dd;--wb-on-accent:#fff;--wb-danger:#a3201a;--wb-danger-bg:#f8e6e3;--wb-warn:#7f4a00;--wb-warn-bg:#f6e7c8;--wb-b0:#2f5d8a;--wb-b1:#7a5c1e;--wb-b2:#3f6b45;--wb-b3:#6b4a86;--wb-b4:#2e6b6b;--wb-b5:#8a6040;--wb-b6:#4a4f7a;--wb-b7:#6e6a2a;--wb-shadow-sm:0 0 #0000;--wb-shadow:0 0 #0000;--wb-shadow-lg:0 0 #0000;--lightningcss-light:initial;--lightningcss-dark: ;color-scheme:light}[data-palette=swiss],[data-palette=swiss] [data-theme=light],[data-palette=swiss] wrybill-canvas{--wb-sans:\"Archivo\", sans-serif;--wb-serif:\"Archivo\", sans-serif;--wb-mono:\"JetBrains Mono\", monospace;--wb-radius-xs:0px;--wb-radius-sm:0px;--wb-radius-md:0px;--wb-radius-lg:0px;--wb-radius-xl:0px;--wb-weight-heading:800;--wb-bg:#f2f2f2;--wb-canvas:#fafafa;--wb-grid:#d4d4d4;--wb-surface:#fff;--wb-surface-hover:#f2f2f2;--wb-fg:#0a0a0a;--wb-muted:#525252;--wb-border:#e0e0e0;--wb-border-strong:#0a0a0a;--wb-edge:#0a0a0a;--wb-accent:#d90021;--wb-accent-hover:#b0001a;--wb-accent-soft:#fde6ea;--wb-on-accent:#fff;--wb-danger:#b3001b;--wb-danger-bg:#fde6ea;--wb-warn:#8a4b00;--wb-warn-bg:#fdecc8;--wb-b0:#0050b3;--wb-b1:#e09b00;--wb-b2:#00875a;--wb-b3:#6f2dbd;--wb-b4:#0090c0;--wb-b5:#c75b00;--wb-b6:#4f7a1f;--wb-b7:#8a5a3c;--wb-shadow-sm:0 0 #0000;--wb-shadow:0 0 #0000;--wb-shadow-lg:0 0 #0000;--lightningcss-light:initial;--lightningcss-dark: ;color-scheme:light}@media (prefers-color-scheme:dark){[data-palette=swiss]:not([data-theme=light]),[data-palette=swiss]:not([data-theme=light]) wrybill-canvas:not([theme=light]){--wb-bg:#000;--wb-canvas:#0a0a0a;--wb-grid:#262626;--wb-surface:#111;--wb-surface-hover:#1c1c1c;--wb-fg:#f5f5f5;--wb-muted:#a3a3a3;--wb-border:#262626;--wb-border-strong:#f5f5f5;--wb-edge:#f5f5f5;--wb-accent:#ff3352;--wb-accent-hover:#ff667d;--wb-accent-soft:#3d0a12;--wb-on-accent:#000;--wb-danger:#ff6b80;--wb-danger-bg:#3d0a12;--wb-warn:#ffc35c;--wb-warn-bg:#3a2a0a;--wb-b0:#5ea0ff;--wb-b1:#ffc233;--wb-b2:#3ddc97;--wb-b3:#b388ff;--wb-b4:#4fd2ff;--wb-b5:#ff9a4d;--wb-b6:#9bd45a;--wb-b7:#d6a27e;--wb-shadow-sm:0 0 #0000;--wb-shadow:0 0 #0000;--wb-shadow-lg:0 0 #0000;--lightningcss-light: ;--lightningcss-dark:initial;color-scheme:dark}}[data-palette=swiss][data-theme=dark],[data-palette=swiss] [data-theme=dark],[data-palette=swiss] wrybill-canvas[theme=dark]{--wb-bg:#000;--wb-canvas:#0a0a0a;--wb-grid:#262626;--wb-surface:#111;--wb-surface-hover:#1c1c1c;--wb-fg:#f5f5f5;--wb-muted:#a3a3a3;--wb-border:#262626;--wb-border-strong:#f5f5f5;--wb-edge:#f5f5f5;--wb-accent:#ff3352;--wb-accent-hover:#ff667d;--wb-accent-soft:#3d0a12;--wb-on-accent:#000;--wb-danger:#ff6b80;--wb-danger-bg:#3d0a12;--wb-warn:#ffc35c;--wb-warn-bg:#3a2a0a;--wb-b0:#5ea0ff;--wb-b1:#ffc233;--wb-b2:#3ddc97;--wb-b3:#b388ff;--wb-b4:#4fd2ff;--wb-b5:#ff9a4d;--wb-b6:#9bd45a;--wb-b7:#d6a27e;--wb-shadow-sm:0 0 #0000;--wb-shadow:0 0 #0000;--wb-shadow-lg:0 0 #0000;--lightningcss-light: ;--lightningcss-dark:initial;color-scheme:dark}[data-palette=swiss] [data-theme=light] wrybill-canvas,[data-palette=swiss] wrybill-canvas[theme=light]{--wb-bg:#f2f2f2;--wb-canvas:#fafafa;--wb-grid:#d4d4d4;--wb-surface:#fff;--wb-surface-hover:#f2f2f2;--wb-fg:#0a0a0a;--wb-muted:#525252;--wb-border:#e0e0e0;--wb-border-strong:#0a0a0a;--wb-edge:#0a0a0a;--wb-accent:#d90021;--wb-accent-hover:#b0001a;--wb-accent-soft:#fde6ea;--wb-on-accent:#fff;--wb-danger:#b3001b;--wb-danger-bg:#fde6ea;--wb-warn:#8a4b00;--wb-warn-bg:#fdecc8;--wb-b0:#0050b3;--wb-b1:#e09b00;--wb-b2:#00875a;--wb-b3:#6f2dbd;--wb-b4:#0090c0;--wb-b5:#c75b00;--wb-b6:#4f7a1f;--wb-b7:#8a5a3c;--wb-shadow-sm:0 0 #0000;--wb-shadow:0 0 #0000;--wb-shadow-lg:0 0 #0000;--lightningcss-light:initial;--lightningcss-dark: ;color-scheme:light}[data-palette=field],[data-palette=field] [data-theme=light],[data-palette=field] wrybill-canvas{--wb-sans:\"Bricolage Grotesque\", sans-serif;--wb-serif:\"Fraunces\", Georgia, serif;--wb-mono:\"DM Mono\", monospace;--wb-radius-xs:4px;--wb-radius-sm:8px;--wb-radius-md:12px;--wb-radius-lg:16px;--wb-radius-xl:20px;--wb-weight-heading:600;--wb-bg:#e4e7da;--wb-canvas:#eef0e6;--wb-grid:#c9cebb;--wb-surface:#fbf9f1;--wb-surface-hover:#f2f1e6;--wb-fg:#22261b;--wb-muted:#565c4a;--wb-border:#dde0d0;--wb-border-strong:#c3c8b2;--wb-edge:#7e846f;--wb-accent:#b23c17;--wb-accent-hover:#962f10;--wb-accent-soft:#f8e2d6;--wb-on-accent:#fff;--wb-danger:#a8261c;--wb-danger-bg:#f7e1dd;--wb-warn:#7a4c00;--wb-warn-bg:#f5e6c4;--wb-b0:#7d4e9e;--wb-b1:#2f6f8f;--wb-b2:#8a7a12;--wb-b3:#2f7a4a;--wb-b4:#a33b5f;--wb-b5:#5a6e2a;--wb-b6:#8c5a2b;--wb-b7:#4b5a8c;--wb-shadow-sm:0 1px 2px #3c321414;--wb-shadow:0 1px 2px #3c321414, 0 6px 16px -4px #3c321424;--wb-shadow-lg:0 4px 8px #3c321414, 0 20px 40px -10px #3c321447;--lightningcss-light:initial;--lightningcss-dark: ;color-scheme:light}@media (prefers-color-scheme:dark){[data-palette=field]:not([data-theme=light]),[data-palette=field]:not([data-theme=light]) wrybill-canvas:not([theme=light]){--wb-bg:#11140e;--wb-canvas:#161a12;--wb-grid:#2a3024;--wb-surface:#1c2118;--wb-surface-hover:#252b20;--wb-fg:#ece9dc;--wb-muted:#a9ad99;--wb-border:#2f3528;--wb-border-strong:#424a39;--wb-edge:#6f7862;--wb-accent:#f08a5d;--wb-accent-hover:#f6a882;--wb-accent-soft:#3e2618;--wb-on-accent:#1d0f08;--wb-danger:#f0968a;--wb-danger-bg:#3a1c18;--wb-warn:#e8c06a;--wb-warn-bg:#3a2d12;--wb-b0:#c4a0e0;--wb-b1:#7fc0dc;--wb-b2:#d6c45a;--wb-b3:#7cc795;--wb-b4:#e48aa8;--wb-b5:#b0c870;--wb-b6:#d6a274;--wb-b7:#9fadde;--wb-shadow-sm:0 1px 2px #0006;--wb-shadow:0 1px 2px #0006, 0 6px 16px -4px #00000080;--wb-shadow-lg:0 4px 8px #0006, 0 20px 40px -10px #000000b3;--lightningcss-light: ;--lightningcss-dark:initial;color-scheme:dark}}[data-palette=field][data-theme=dark],[data-palette=field] [data-theme=dark],[data-palette=field] wrybill-canvas[theme=dark]{--wb-bg:#11140e;--wb-canvas:#161a12;--wb-grid:#2a3024;--wb-surface:#1c2118;--wb-surface-hover:#252b20;--wb-fg:#ece9dc;--wb-muted:#a9ad99;--wb-border:#2f3528;--wb-border-strong:#424a39;--wb-edge:#6f7862;--wb-accent:#f08a5d;--wb-accent-hover:#f6a882;--wb-accent-soft:#3e2618;--wb-on-accent:#1d0f08;--wb-danger:#f0968a;--wb-danger-bg:#3a1c18;--wb-warn:#e8c06a;--wb-warn-bg:#3a2d12;--wb-b0:#c4a0e0;--wb-b1:#7fc0dc;--wb-b2:#d6c45a;--wb-b3:#7cc795;--wb-b4:#e48aa8;--wb-b5:#b0c870;--wb-b6:#d6a274;--wb-b7:#9fadde;--wb-shadow-sm:0 1px 2px #0006;--wb-shadow:0 1px 2px #0006, 0 6px 16px -4px #00000080;--wb-shadow-lg:0 4px 8px #0006, 0 20px 40px -10px #000000b3;--lightningcss-light: ;--lightningcss-dark:initial;color-scheme:dark}[data-palette=field] [data-theme=light] wrybill-canvas,[data-palette=field] wrybill-canvas[theme=light]{--wb-bg:#e4e7da;--wb-canvas:#eef0e6;--wb-grid:#c9cebb;--wb-surface:#fbf9f1;--wb-surface-hover:#f2f1e6;--wb-fg:#22261b;--wb-muted:#565c4a;--wb-border:#dde0d0;--wb-border-strong:#c3c8b2;--wb-edge:#7e846f;--wb-accent:#b23c17;--wb-accent-hover:#962f10;--wb-accent-soft:#f8e2d6;--wb-on-accent:#fff;--wb-danger:#a8261c;--wb-danger-bg:#f7e1dd;--wb-warn:#7a4c00;--wb-warn-bg:#f5e6c4;--wb-b0:#7d4e9e;--wb-b1:#2f6f8f;--wb-b2:#8a7a12;--wb-b3:#2f7a4a;--wb-b4:#a33b5f;--wb-b5:#5a6e2a;--wb-b6:#8c5a2b;--wb-b7:#4b5a8c;--wb-shadow-sm:0 1px 2px #3c321414;--wb-shadow:0 1px 2px #3c321414, 0 6px 16px -4px #3c321424;--wb-shadow-lg:0 4px 8px #3c321414, 0 20px 40px -10px #3c321447;--lightningcss-light:initial;--lightningcss-dark: ;color-scheme:light}[data-palette=observatory],[data-palette=observatory] [data-theme=light],[data-palette=observatory] wrybill-canvas{--wb-sans:\"Space Grotesk\", sans-serif;--wb-serif:\"Space Grotesk\", sans-serif;--wb-mono:\"JetBrains Mono\", monospace;--wb-radius-xs:3px;--wb-radius-sm:6px;--wb-radius-md:10px;--wb-radius-lg:14px;--wb-radius-xl:18px;--wb-weight-heading:600;--wb-bg:#e6eaf2;--wb-canvas:#eef1f7;--wb-grid:#c5cddb;--wb-surface:#fff;--wb-surface-hover:#f0f3f8;--wb-fg:#0d1324;--wb-muted:#4f5a70;--wb-border:#d8deea;--wb-border-strong:#b9c3d6;--wb-edge:#7b879c;--wb-accent:#4a6b00;--wb-accent-hover:#3a5400;--wb-accent-soft:#ecf5d6;--wb-on-accent:#fff;--wb-danger:#c0262d;--wb-danger-bg:#fbe7e7;--wb-warn:#8a4b00;--wb-warn-bg:#fdecc8;--wb-b0:#d0405c;--wb-b1:#6a46d8;--wb-b2:#b07800;--wb-b3:#0f8a72;--wb-b4:#1f78c8;--wb-b5:#c03a9a;--wb-b6:#5a8a10;--wb-b7:#c0602a;--wb-shadow-sm:0 1px 2px #0d13240f;--wb-shadow:0 1px 2px #0d132414, 0 6px 18px -6px #0d13242e;--wb-shadow-lg:0 2px 4px #0d13240f, 0 18px 40px -10px #0d13244d;--lightningcss-light:initial;--lightningcss-dark: ;color-scheme:light}@media (prefers-color-scheme:dark){[data-palette=observatory]:not([data-theme=light]),[data-palette=observatory]:not([data-theme=light]) wrybill-canvas:not([theme=light]){--wb-bg:#05070f;--wb-canvas:#080b16;--wb-grid:#1a2238;--wb-surface:#0e1322;--wb-surface-hover:#161d31;--wb-fg:#e8edff;--wb-muted:#8f9bbd;--wb-border:#1c2440;--wb-border-strong:#2b3558;--wb-edge:#5d6a99;--wb-accent:#c8ff3d;--wb-accent-hover:#dcff80;--wb-accent-soft:#26331a;--wb-on-accent:#0b1200;--wb-danger:#ff7a85;--wb-danger-bg:#3a1418;--wb-warn:#ffd166;--wb-warn-bg:#33290f;--wb-b0:#ff7a90;--wb-b1:#b28dff;--wb-b2:#ffd166;--wb-b3:#4ee6c4;--wb-b4:#5cc8ff;--wb-b5:#ff8fd8;--wb-b6:#9be564;--wb-b7:#ffa86b;--wb-shadow-sm:0 0 0 1px #8ca0ff0f, 0 1px 2px #0009;--wb-shadow:0 0 0 1px #8ca0ff14, 0 8px 24px -8px #000c, 0 0 20px -6px #5cc8ff2e;--wb-shadow-lg:0 0 0 1px #c8ff3d2e, 0 0 28px -4px #c8ff3d38, 0 20px 48px -10px #000000e6;--lightningcss-light: ;--lightningcss-dark:initial;color-scheme:dark}}[data-palette=observatory][data-theme=dark],[data-palette=observatory] [data-theme=dark],[data-palette=observatory] wrybill-canvas[theme=dark]{--wb-bg:#05070f;--wb-canvas:#080b16;--wb-grid:#1a2238;--wb-surface:#0e1322;--wb-surface-hover:#161d31;--wb-fg:#e8edff;--wb-muted:#8f9bbd;--wb-border:#1c2440;--wb-border-strong:#2b3558;--wb-edge:#5d6a99;--wb-accent:#c8ff3d;--wb-accent-hover:#dcff80;--wb-accent-soft:#26331a;--wb-on-accent:#0b1200;--wb-danger:#ff7a85;--wb-danger-bg:#3a1418;--wb-warn:#ffd166;--wb-warn-bg:#33290f;--wb-b0:#ff7a90;--wb-b1:#b28dff;--wb-b2:#ffd166;--wb-b3:#4ee6c4;--wb-b4:#5cc8ff;--wb-b5:#ff8fd8;--wb-b6:#9be564;--wb-b7:#ffa86b;--wb-shadow-sm:0 0 0 1px #8ca0ff0f, 0 1px 2px #0009;--wb-shadow:0 0 0 1px #8ca0ff14, 0 8px 24px -8px #000c, 0 0 20px -6px #5cc8ff2e;--wb-shadow-lg:0 0 0 1px #c8ff3d2e, 0 0 28px -4px #c8ff3d38, 0 20px 48px -10px #000000e6;--lightningcss-light: ;--lightningcss-dark:initial;color-scheme:dark}[data-palette=observatory] [data-theme=light] wrybill-canvas,[data-palette=observatory] wrybill-canvas[theme=light]{--wb-bg:#e6eaf2;--wb-canvas:#eef1f7;--wb-grid:#c5cddb;--wb-surface:#fff;--wb-surface-hover:#f0f3f8;--wb-fg:#0d1324;--wb-muted:#4f5a70;--wb-border:#d8deea;--wb-border-strong:#b9c3d6;--wb-edge:#7b879c;--wb-accent:#4a6b00;--wb-accent-hover:#3a5400;--wb-accent-soft:#ecf5d6;--wb-on-accent:#fff;--wb-danger:#c0262d;--wb-danger-bg:#fbe7e7;--wb-warn:#8a4b00;--wb-warn-bg:#fdecc8;--wb-b0:#d0405c;--wb-b1:#6a46d8;--wb-b2:#b07800;--wb-b3:#0f8a72;--wb-b4:#1f78c8;--wb-b5:#c03a9a;--wb-b6:#5a8a10;--wb-b7:#c0602a;--wb-shadow-sm:0 1px 2px #0d13240f;--wb-shadow:0 1px 2px #0d132414, 0 6px 18px -6px #0d13242e;--wb-shadow-lg:0 2px 4px #0d13240f, 0 18px 40px -10px #0d13244d;--lightningcss-light:initial;--lightningcss-dark: ;color-scheme:light}[data-palette=blueprint],[data-palette=blueprint] [data-theme=light],[data-palette=blueprint] wrybill-canvas{--wb-sans:\"IBM Plex Sans\", sans-serif;--wb-serif:\"Space Grotesk\", sans-serif;--wb-mono:\"JetBrains Mono\", monospace;--wb-radius-xs:1px;--wb-radius-sm:2px;--wb-radius-md:2px;--wb-radius-lg:3px;--wb-radius-xl:4px;--wb-weight-heading:600;--wb-bg:#0b3a66;--wb-canvas:#0d4373;--wb-grid:#2f6ea8;--wb-surface:#104a80;--wb-surface-hover:#15558f;--wb-fg:#f0f7ff;--wb-muted:#b4d0ee;--wb-border:#2c679f;--wb-border-strong:#4d86bd;--wb-edge:#9cc2e8;--wb-accent:#ffcf3f;--wb-accent-hover:#ffdc73;--wb-accent-soft:#174f85;--wb-on-accent:#0b2a4a;--wb-danger:#ffaaa0;--wb-danger-bg:#4a2030;--wb-warn:#ffd27a;--wb-warn-bg:#3d3a2a;--wb-b0:#ff9b85;--wb-b1:#d2c2ff;--wb-b2:#ffe08a;--wb-b3:#7fe3c8;--wb-b4:#9ad8ff;--wb-b5:#ffa8d8;--wb-b6:#c7e88a;--wb-b7:#f2c29b;--wb-shadow-sm:0 0 #0000;--wb-shadow:0 0 #0000;--wb-shadow-lg:0 0 #0000;--lightningcss-light:initial;--lightningcss-dark: ;color-scheme:light}@media (prefers-color-scheme:dark){[data-palette=blueprint]:not([data-theme=light]),[data-palette=blueprint]:not([data-theme=light]) wrybill-canvas:not([theme=light]){--wb-bg:#061a30;--wb-canvas:#07213b;--wb-grid:#183f66;--wb-surface:#0a2a4a;--wb-surface-hover:#0f3459;--wb-fg:#e6f1ff;--wb-muted:#9dbbdc;--wb-border:#1b4573;--wb-border-strong:#2d5d91;--wb-edge:#7ea6d3;--wb-accent:#ffcf3f;--wb-accent-hover:#ffdc73;--wb-accent-soft:#1a4470;--wb-on-accent:#0b2a4a;--wb-danger:#ff9b8f;--wb-danger-bg:#401c28;--wb-warn:#ffd27a;--wb-warn-bg:#33301f;--wb-b0:#ff9b85;--wb-b1:#d2c2ff;--wb-b2:#ffe08a;--wb-b3:#7fe3c8;--wb-b4:#9ad8ff;--wb-b5:#ffa8d8;--wb-b6:#c7e88a;--wb-b7:#f2c29b;--wb-shadow-sm:0 0 #0000;--wb-shadow:0 0 #0000;--wb-shadow-lg:0 0 #0000;--lightningcss-light: ;--lightningcss-dark:initial;color-scheme:dark}}[data-palette=blueprint][data-theme=dark],[data-palette=blueprint] [data-theme=dark],[data-palette=blueprint] wrybill-canvas[theme=dark]{--wb-bg:#061a30;--wb-canvas:#07213b;--wb-grid:#183f66;--wb-surface:#0a2a4a;--wb-surface-hover:#0f3459;--wb-fg:#e6f1ff;--wb-muted:#9dbbdc;--wb-border:#1b4573;--wb-border-strong:#2d5d91;--wb-edge:#7ea6d3;--wb-accent:#ffcf3f;--wb-accent-hover:#ffdc73;--wb-accent-soft:#1a4470;--wb-on-accent:#0b2a4a;--wb-danger:#ff9b8f;--wb-danger-bg:#401c28;--wb-warn:#ffd27a;--wb-warn-bg:#33301f;--wb-b0:#ff9b85;--wb-b1:#d2c2ff;--wb-b2:#ffe08a;--wb-b3:#7fe3c8;--wb-b4:#9ad8ff;--wb-b5:#ffa8d8;--wb-b6:#c7e88a;--wb-b7:#f2c29b;--wb-shadow-sm:0 0 #0000;--wb-shadow:0 0 #0000;--wb-shadow-lg:0 0 #0000;--lightningcss-light: ;--lightningcss-dark:initial;color-scheme:dark}[data-palette=blueprint] [data-theme=light] wrybill-canvas,[data-palette=blueprint] wrybill-canvas[theme=light]{--wb-bg:#0b3a66;--wb-canvas:#0d4373;--wb-grid:#2f6ea8;--wb-surface:#104a80;--wb-surface-hover:#15558f;--wb-fg:#f0f7ff;--wb-muted:#b4d0ee;--wb-border:#2c679f;--wb-border-strong:#4d86bd;--wb-edge:#9cc2e8;--wb-accent:#ffcf3f;--wb-accent-hover:#ffdc73;--wb-accent-soft:#174f85;--wb-on-accent:#0b2a4a;--wb-danger:#ffaaa0;--wb-danger-bg:#4a2030;--wb-warn:#ffd27a;--wb-warn-bg:#3d3a2a;--wb-b0:#ff9b85;--wb-b1:#d2c2ff;--wb-b2:#ffe08a;--wb-b3:#7fe3c8;--wb-b4:#9ad8ff;--wb-b5:#ffa8d8;--wb-b6:#c7e88a;--wb-b7:#f2c29b;--wb-shadow-sm:0 0 #0000;--wb-shadow:0 0 #0000;--wb-shadow-lg:0 0 #0000;--lightningcss-light:initial;--lightningcss-dark: ;color-scheme:light}[data-palette=riso],[data-palette=riso] [data-theme=light],[data-palette=riso] wrybill-canvas{--wb-sans:\"Bricolage Grotesque\", sans-serif;--wb-serif:\"Bricolage Grotesque\", sans-serif;--wb-mono:\"JetBrains Mono\", monospace;--wb-radius-xs:3px;--wb-radius-sm:6px;--wb-radius-md:8px;--wb-radius-lg:10px;--wb-radius-xl:14px;--wb-weight-heading:800;--wb-bg:#f6f0e2;--wb-canvas:#fbf6ea;--wb-grid:#d9cfb8;--wb-surface:#fffdf6;--wb-surface-hover:#fbf3df;--wb-fg:#111;--wb-muted:#4d4740;--wb-border:#111;--wb-border-strong:#111;--wb-edge:#111;--wb-accent:#d0115f;--wb-accent-hover:#a80d4c;--wb-accent-soft:#ffd6e7;--wb-on-accent:#fff;--wb-danger:#c2131f;--wb-danger-bg:#ffe0dc;--wb-warn:#7a4300;--wb-warn-bg:#ffe7a8;--wb-b0:#e2531c;--wb-b1:#3d5afe;--wb-b2:#c48a00;--wb-b3:#00a676;--wb-b4:#8338ec;--wb-b5:#0890b8;--wb-b6:#d61f4d;--wb-b7:#4f8a2b;--wb-shadow-sm:2px 2px 0 #111;--wb-shadow:3px 3px 0 #111;--wb-shadow-lg:5px 5px 0 #111;--lightningcss-light:initial;--lightningcss-dark: ;color-scheme:light}@media (prefers-color-scheme:dark){[data-palette=riso]:not([data-theme=light]),[data-palette=riso]:not([data-theme=light]) wrybill-canvas:not([theme=light]){--wb-bg:#121212;--wb-canvas:#171717;--wb-grid:#2e2e2e;--wb-surface:#1d1d1d;--wb-surface-hover:#262626;--wb-fg:#f6f0e2;--wb-muted:#b3ab9c;--wb-border:#f6f0e2;--wb-border-strong:#f6f0e2;--wb-edge:#f6f0e2;--wb-accent:#ff5c9d;--wb-accent-hover:#ff85b6;--wb-accent-soft:#47182d;--wb-on-accent:#111;--wb-danger:#ff7a6e;--wb-danger-bg:#401614;--wb-warn:#ffcf5c;--wb-warn-bg:#3a2c0a;--wb-b0:#ff7a45;--wb-b1:#8095ff;--wb-b2:#ffc533;--wb-b3:#2fd69c;--wb-b4:#a874ff;--wb-b5:#3cc7f0;--wb-b6:#ff5c7f;--wb-b7:#8acb52;--wb-shadow-sm:2px 2px 0 #ff5c9d;--wb-shadow:3px 3px 0 #ff5c9d;--wb-shadow-lg:5px 5px 0 #ff5c9d;--lightningcss-light: ;--lightningcss-dark:initial;color-scheme:dark}}[data-palette=riso][data-theme=dark],[data-palette=riso] [data-theme=dark],[data-palette=riso] wrybill-canvas[theme=dark]{--wb-bg:#121212;--wb-canvas:#171717;--wb-grid:#2e2e2e;--wb-surface:#1d1d1d;--wb-surface-hover:#262626;--wb-fg:#f6f0e2;--wb-muted:#b3ab9c;--wb-border:#f6f0e2;--wb-border-strong:#f6f0e2;--wb-edge:#f6f0e2;--wb-accent:#ff5c9d;--wb-accent-hover:#ff85b6;--wb-accent-soft:#47182d;--wb-on-accent:#111;--wb-danger:#ff7a6e;--wb-danger-bg:#401614;--wb-warn:#ffcf5c;--wb-warn-bg:#3a2c0a;--wb-b0:#ff7a45;--wb-b1:#8095ff;--wb-b2:#ffc533;--wb-b3:#2fd69c;--wb-b4:#a874ff;--wb-b5:#3cc7f0;--wb-b6:#ff5c7f;--wb-b7:#8acb52;--wb-shadow-sm:2px 2px 0 #ff5c9d;--wb-shadow:3px 3px 0 #ff5c9d;--wb-shadow-lg:5px 5px 0 #ff5c9d;--lightningcss-light: ;--lightningcss-dark:initial;color-scheme:dark}[data-palette=riso] [data-theme=light] wrybill-canvas,[data-palette=riso] wrybill-canvas[theme=light]{--wb-bg:#f6f0e2;--wb-canvas:#fbf6ea;--wb-grid:#d9cfb8;--wb-surface:#fffdf6;--wb-surface-hover:#fbf3df;--wb-fg:#111;--wb-muted:#4d4740;--wb-border:#111;--wb-border-strong:#111;--wb-edge:#111;--wb-accent:#d0115f;--wb-accent-hover:#a80d4c;--wb-accent-soft:#ffd6e7;--wb-on-accent:#fff;--wb-danger:#c2131f;--wb-danger-bg:#ffe0dc;--wb-warn:#7a4300;--wb-warn-bg:#ffe7a8;--wb-b0:#e2531c;--wb-b1:#3d5afe;--wb-b2:#c48a00;--wb-b3:#00a676;--wb-b4:#8338ec;--wb-b5:#0890b8;--wb-b6:#d61f4d;--wb-b7:#4f8a2b;--wb-shadow-sm:2px 2px 0 #111;--wb-shadow:3px 3px 0 #111;--wb-shadow-lg:5px 5px 0 #111;--lightningcss-light:initial;--lightningcss-dark: ;color-scheme:light}[data-palette=tropical],[data-palette=tropical] [data-theme=light],[data-palette=tropical] wrybill-canvas{--wb-sans:\"DM Sans\", sans-serif;--wb-serif:\"Instrument Serif\", Georgia, serif;--wb-mono:\"DM Mono\", monospace;--wb-radius-xs:4px;--wb-radius-sm:10px;--wb-radius-md:14px;--wb-radius-lg:18px;--wb-radius-xl:24px;--wb-weight-heading:400;--wb-bg:#e7efe3;--wb-canvas:#f1f6ed;--wb-grid:#c7d6c2;--wb-surface:#fcfdf9;--wb-surface-hover:#f0f5ec;--wb-fg:#0f2a1d;--wb-muted:#45604f;--wb-border:#d5e2d0;--wb-border-strong:#b6cbb1;--wb-edge:#6f8c78;--wb-accent:#0a7a55;--wb-accent-hover:#076143;--wb-accent-soft:#dcf1e6;--wb-on-accent:#fff;--wb-danger:#b4232f;--wb-danger-bg:#fbe5e5;--wb-warn:#7a4800;--wb-warn-bg:#fbe9c0;--wb-b0:#e0522f;--wb-b1:#7b3fa0;--wb-b2:#b98100;--wb-b3:#0f86a0;--wb-b4:#d6336c;--wb-b5:#4f8a10;--wb-b6:sienna;--wb-b7:#3d5ab8;--wb-shadow-sm:0 1px 2px #0c3c240f;--wb-shadow:0 1px 2px #0c3c2412, 0 6px 18px -6px #0c3c242e;--wb-shadow-lg:0 4px 10px #0c3c2412, 0 22px 44px -12px #0c3c2452;--lightningcss-light:initial;--lightningcss-dark: ;color-scheme:light}@media (prefers-color-scheme:dark){[data-palette=tropical]:not([data-theme=light]),[data-palette=tropical]:not([data-theme=light]) wrybill-canvas:not([theme=light]){--wb-bg:#07140f;--wb-canvas:#0a1a13;--wb-grid:#1d3529;--wb-surface:#0f2219;--wb-surface-hover:#163021;--wb-fg:#e4f2e8;--wb-muted:#93b3a1;--wb-border:#1d3a2b;--wb-border-strong:#2b5040;--wb-edge:#4f7a64;--wb-accent:#4fe0a5;--wb-accent-hover:#7aeebf;--wb-accent-soft:#123d2c;--wb-on-accent:#032016;--wb-danger:#ff8f8f;--wb-danger-bg:#3d1717;--wb-warn:#ffcf5c;--wb-warn-bg:#3a2c0a;--wb-b0:#ff8a5c;--wb-b1:#c79bf0;--wb-b2:#ffcf4a;--wb-b3:#4fd2e8;--wb-b4:#ff7aa8;--wb-b5:#a6e05a;--wb-b6:#e0a27a;--wb-b7:#8fa8ff;--wb-shadow-sm:0 1px 2px #00000073;--wb-shadow:inset 0 1px 0 #78ffbe0a, 0 1px 2px #00000080, 0 8px 22px -8px #0009;--wb-shadow-lg:0 0 0 1px #4fe0a51f, 0 20px 48px -12px #000c;--lightningcss-light: ;--lightningcss-dark:initial;color-scheme:dark}}[data-palette=tropical][data-theme=dark],[data-palette=tropical] [data-theme=dark],[data-palette=tropical] wrybill-canvas[theme=dark]{--wb-bg:#07140f;--wb-canvas:#0a1a13;--wb-grid:#1d3529;--wb-surface:#0f2219;--wb-surface-hover:#163021;--wb-fg:#e4f2e8;--wb-muted:#93b3a1;--wb-border:#1d3a2b;--wb-border-strong:#2b5040;--wb-edge:#4f7a64;--wb-accent:#4fe0a5;--wb-accent-hover:#7aeebf;--wb-accent-soft:#123d2c;--wb-on-accent:#032016;--wb-danger:#ff8f8f;--wb-danger-bg:#3d1717;--wb-warn:#ffcf5c;--wb-warn-bg:#3a2c0a;--wb-b0:#ff8a5c;--wb-b1:#c79bf0;--wb-b2:#ffcf4a;--wb-b3:#4fd2e8;--wb-b4:#ff7aa8;--wb-b5:#a6e05a;--wb-b6:#e0a27a;--wb-b7:#8fa8ff;--wb-shadow-sm:0 1px 2px #00000073;--wb-shadow:inset 0 1px 0 #78ffbe0a, 0 1px 2px #00000080, 0 8px 22px -8px #0009;--wb-shadow-lg:0 0 0 1px #4fe0a51f, 0 20px 48px -12px #000c;--lightningcss-light: ;--lightningcss-dark:initial;color-scheme:dark}[data-palette=tropical] [data-theme=light] wrybill-canvas,[data-palette=tropical] wrybill-canvas[theme=light]{--wb-bg:#e7efe3;--wb-canvas:#f1f6ed;--wb-grid:#c7d6c2;--wb-surface:#fcfdf9;--wb-surface-hover:#f0f5ec;--wb-fg:#0f2a1d;--wb-muted:#45604f;--wb-border:#d5e2d0;--wb-border-strong:#b6cbb1;--wb-edge:#6f8c78;--wb-accent:#0a7a55;--wb-accent-hover:#076143;--wb-accent-soft:#dcf1e6;--wb-on-accent:#fff;--wb-danger:#b4232f;--wb-danger-bg:#fbe5e5;--wb-warn:#7a4800;--wb-warn-bg:#fbe9c0;--wb-b0:#e0522f;--wb-b1:#7b3fa0;--wb-b2:#b98100;--wb-b3:#0f86a0;--wb-b4:#d6336c;--wb-b5:#4f8a10;--wb-b6:sienna;--wb-b7:#3d5ab8;--wb-shadow-sm:0 1px 2px #0c3c240f;--wb-shadow:0 1px 2px #0c3c2412, 0 6px 18px -6px #0c3c242e;--wb-shadow-lg:0 4px 10px #0c3c2412, 0 22px 44px -12px #0c3c2452;--lightningcss-light:initial;--lightningcss-dark: ;color-scheme:light}}@layer wb.base,wb.primitives;", Yn = ":host{min-height:240px;font-family:var(--wb-sans);color:var(--wb-fg);display:block;position:relative}*{box-sizing:border-box}button{font:inherit;color:inherit}.stage{background-color:var(--wb-canvas);background-image:radial-gradient(var(--wb-grid) 1px, transparent 1.3px);touch-action:none;cursor:grab;position:absolute;inset:0;overflow:hidden}.stage.panning{cursor:grabbing}.world{transform-origin:0 0;position:absolute;top:0;left:0}.world.ease{transition:transform var(--wb-dur-slow) var(--wb-ease)}.world svg{pointer-events:none;width:1px;height:1px;position:absolute;top:0;left:0;overflow:visible}.under{z-index:0}.node{z-index:3}.node.box,.node.group{z-index:1}.over{z-index:2}.nodes{position:absolute;top:0;left:0}.node{border-radius:var(--wb-radius-lg);border:1px solid #0000;outline:none;position:absolute;top:0;left:0}.node.ghost{pointer-events:none}.card{background:var(--wb-surface);border:1px solid var(--wb-border);border-radius:var(--wb-radius-md);height:48px;box-shadow:var(--wb-shadow);cursor:pointer;-webkit-user-select:none;user-select:none;transition:border-color var(--wb-dur-fast) var(--wb-ease), box-shadow var(--wb-dur-base) var(--wb-ease);align-items:center;gap:9px;padding:0 7px 0 11px;display:flex;position:relative}.node:hover>.card{border-color:color-mix(in srgb, var(--branch) 50%, var(--wb-border));box-shadow:var(--wb-shadow-lg)}.node:focus-visible>.card{outline:2px solid var(--wb-accent);outline-offset:2px}.dot{background:var(--branch);border-radius:2px;flex:none;width:8px;height:8px}.dot.k-property{border-radius:50%}.dot.k-datatype{border-radius:0;transform:rotate(45deg)scale(.85)}.dot.k-individual{clip-path:polygon(50% 0,100% 100%,0 100%);border-radius:0}.txt{flex:1;min-width:0}.ln{align-items:center;gap:5px;min-width:0;display:flex}.lbl{min-width:0;font-size:var(--wb-text-md);font-weight:var(--wb-weight-medium);white-space:nowrap;text-overflow:ellipsis;line-height:1.25;overflow:hidden}.ext{border:1px solid var(--wb-border);border-radius:var(--wb-radius-xs);background:var(--wb-canvas);font:var(--wb-text-2xs) / 1.5 var(--wb-mono);color:var(--wb-muted);flex:none;padding:0 4px}.pill{border-radius:var(--wb-radius-pill);background:var(--wb-canvas);height:16px;color:var(--wb-muted);box-shadow:inset 0 0 0 1px var(--wb-border);font:var(--wb-weight-bold) var(--wb-text-2xs) var(--wb-mono);font-variant-numeric:tabular-nums;white-space:nowrap;flex:none;align-items:center;padding:0 5px;display:inline-flex}.sub{font:var(--wb-weight-regular) var(--wb-text-2xs) var(--wb-mono);color:var(--wb-muted);white-space:nowrap;text-overflow:ellipsis;overflow:hidden}.kids{border-radius:var(--wb-radius-pill);background:color-mix(in srgb, var(--branch) 14%, var(--wb-surface));min-width:22px;height:22px;color:color-mix(in srgb, var(--branch) 80%, var(--wb-fg));font:var(--wb-weight-bold) var(--wb-text-xs) var(--wb-mono);font-variant-numeric:tabular-nums;cursor:pointer;border:1px solid #0000;flex:none;justify-content:center;align-items:center;padding:0 7px;display:inline-flex}.kids:hover{background:color-mix(in srgb, var(--branch) 24%, var(--wb-surface))}.kids .minus{font-size:var(--wb-text-lg);line-height:1;display:none}.node.open .kids{border-radius:var(--wb-radius-sm);border-color:var(--wb-border);width:22px;color:var(--wb-muted);font-weight:var(--wb-weight-regular);background:0 0;padding:0}.node.open .kids:hover{color:var(--wb-fg);border-color:var(--wb-edge)}.node.open .kids .plus{display:none}.node.open .kids .minus{display:inline}.node.stacked>.card{box-shadow:3px 3px 0 -1px var(--wb-surface), 3px 3px 0 0 var(--wb-border), 6px 6px 0 -1px var(--wb-surface), 6px 6px 0 0 var(--wb-border), var(--wb-shadow)}.node.top>.card{border-color:color-mix(in srgb, var(--branch) 45%, var(--wb-border))}.node.top .lbl{font-weight:var(--wb-weight-bold)}.focus{border:1px solid var(--wb-border);border-radius:var(--wb-radius-sm);background:var(--wb-surface);width:22px;height:22px;color:var(--wb-muted);cursor:pointer;justify-content:center;align-items:center;padding:0;display:none;position:absolute;top:50%;right:44px;translate:0 -50%}.focus svg{fill:none;stroke:currentColor;stroke-width:1.8px;stroke-linecap:round;stroke-linejoin:round;width:14px;height:14px}.node:hover>.card .focus,.focus:focus-visible{display:inline-flex}.focus:hover{color:var(--wb-fg);border-color:var(--wb-edge);background:var(--wb-surface-hover)}.node.row .focus{width:18px;height:18px;right:30px}.node.deprecated .lbl{color:var(--wb-muted);font-weight:var(--wb-weight-regular);text-decoration:line-through}.node.deprecated .dot{background:var(--wb-muted)}.node.deprecated>.card,.node.deprecated.top>.card{border-color:var(--wb-border)}.node.root>.card{background:var(--wb-fg);border-color:var(--wb-fg);color:var(--wb-surface)}.node.root .sub,.node.root.open .kids{color:color-mix(in srgb, var(--wb-surface) 70%, var(--wb-fg));border-color:color-mix(in srgb, var(--wb-surface) 30%, var(--wb-fg))}.node.root .dot{background:var(--wb-surface);border-radius:50%}.node.lit>.card{outline:2px solid color-mix(in srgb, var(--branch) 70%, var(--wb-fg));outline-offset:1px}.node.far{filter:opacity(.4)}.node.sel>.card{outline:2px solid var(--wb-accent);outline-offset:1px;box-shadow:0 0 0 5px color-mix(in srgb, var(--wb-accent) 16%, transparent), var(--wb-shadow)}.node.nolabel .lbl{font:var(--wb-weight-regular) var(--wb-text-2xs) / 1.3 var(--wb-mono);color:var(--wb-muted);white-space:normal;word-break:break-all;-webkit-line-clamp:2;-webkit-box-orient:vertical;display:-webkit-box}.sub:empty{display:none}.node.nolabel .txt:has(.sub:not(:empty)) .lbl{-webkit-line-clamp:1}.node.nolabel.row .lbl{-webkit-line-clamp:1}.node{transition:filter var(--wb-dur-fast) var(--wb-ease)}.node.dim{filter:opacity(.28)}.node.hit>.card{border-color:var(--wb-accent);box-shadow:0 0 0 2px color-mix(in srgb, var(--wb-accent) 22%, transparent)}.node.hit.box>.card,.node.hit.row>.card{background:color-mix(in srgb, var(--wb-accent) 12%, transparent);box-shadow:none}.lbl mark{background:color-mix(in srgb, var(--wb-accent) 24%, transparent);color:inherit;border-radius:2px;padding:0 1px}.hits{border-radius:var(--wb-radius-pill);background:var(--wb-accent);min-width:18px;height:18px;color:var(--wb-on-accent);font:var(--wb-weight-bold) var(--wb-text-2xs) var(--wb-mono);font-variant-numeric:tabular-nums;flex:none;justify-content:center;align-items:center;padding:0 5px;display:inline-flex}.hits[hidden]{display:none}.warn{border-radius:var(--wb-radius-xs);background:var(--wb-warn-bg);min-width:18px;height:18px;color:var(--wb-warn);font:var(--wb-weight-bold) var(--wb-text-2xs) var(--wb-mono);font-variant-numeric:tabular-nums;flex:none;justify-content:center;align-items:center;padding:0 5px;display:inline-flex}.node.row .warn{min-width:16px;height:16px}.e-dim{opacity:.15}.node.box{background:color-mix(in srgb, var(--branch) var(--tint), var(--wb-surface));border-color:color-mix(in srgb, var(--branch) 26%, var(--wb-border))}.node.box>.card{box-shadow:none;background:0 0;border-color:#0000}.node.root.box{background:var(--wb-canvas);border:1px dashed var(--wb-edge)}.node.root.box>.card{color:var(--wb-fg)}.node.root.box .dot{background:var(--wb-fg)}.node.root.box .sub,.node.root.box.open .kids{color:var(--wb-muted);border-color:var(--wb-border)}.node.row{border-radius:var(--wb-radius-sm)}.node.row>.card{border-radius:var(--wb-radius-sm);height:100%;box-shadow:none;background:0 0;border-color:#0000;gap:7px;padding:0 3px 0 8px}.node.row:hover>.card{background:color-mix(in srgb, var(--branch) 12%, transparent);border-color:#0000}.node.row .sub,.rnote{display:none}.node.row .rnote{min-width:0;font:var(--wb-text-2xs) var(--wb-mono);color:var(--wb-muted);white-space:nowrap;text-overflow:ellipsis;flex:0 100 auto;display:block;overflow:hidden}.node.row .lbl{font-size:var(--wb-text-sm);font-weight:var(--wb-weight-regular)}.node.row .dot{width:6px;height:6px}.node.row .kids{min-width:18px;height:18px;font-size:var(--wb-text-2xs);padding:0 6px}.rows{display:none}.node.carded .rows{font-size:var(--wb-text-xs);padding:0 10px 0 12px;line-height:20px;display:block}.r{white-space:nowrap;align-items:baseline;gap:6px;height:20px;display:flex;overflow:hidden}.r.brk{border-top:1px dashed var(--wb-border);height:26px;padding-top:5px}.rh{text-overflow:ellipsis;max-width:58%;color:var(--wb-fg);flex:none;overflow:hidden}.rt{text-overflow:ellipsis;min-width:0;color:var(--wb-muted);flex:1;overflow:hidden}.r i{font-style:normal;font-family:var(--wb-mono);font-size:var(--wb-text-2xs);color:var(--wb-muted)}.r .t{cursor:pointer;border-radius:2px}.r .t:hover{color:var(--wb-accent);text-decoration:underline}.r .t.iri{font:var(--wb-text-2xs) var(--wb-mono)}.r-restriction .rh{color:var(--wb-muted)}.r-individual .rh:before{content:\"\";background:var(--branch);width:5px;height:5px;margin:0 7px 1px 1px;display:inline-block;transform:rotate(45deg)}.r-more{font:var(--wb-weight-bold) var(--wb-text-2xs) var(--wb-mono);color:var(--wb-muted);cursor:pointer}.node.carded:not(.box){background:var(--wb-surface);border-color:var(--wb-border);border-radius:var(--wb-radius-md);box-shadow:var(--wb-shadow);transition:border-color var(--wb-dur-fast) var(--wb-ease), box-shadow var(--wb-dur-base) var(--wb-ease), filter var(--wb-dur-base) var(--wb-ease)}.node.carded:not(.box)>.card{box-shadow:none;background:0 0;border-color:#0000}.node.carded:not(.box):hover{border-color:color-mix(in srgb, var(--branch) 50%, var(--wb-border));box-shadow:var(--wb-shadow-lg)}.node.carded.top:not(.box){border-color:color-mix(in srgb, var(--branch) 45%, var(--wb-border))}.node.carded.stacked:not(.box){box-shadow:3px 3px 0 -1px var(--wb-surface), 3px 3px 0 0 var(--wb-border), 6px 6px 0 -1px var(--wb-surface), 6px 6px 0 0 var(--wb-border), var(--wb-shadow)}.node.carded.lit:not(.box){outline:2px solid color-mix(in srgb, var(--branch) 70%, var(--wb-fg));outline-offset:1px}.node.carded.lit:not(.box)>.card{outline:none}.node.carded.sel:not(.box){outline:2px solid var(--wb-accent);outline-offset:1px}.node.carded.sel:not(.box)>.card{box-shadow:none;outline:none}.node.array>.card{border-style:dashed;border-color:var(--wb-edge);box-shadow:none;cursor:default}.node.array:hover>.card{border-color:var(--wb-edge);box-shadow:none}.node.array .lbl{font:italic var(--wb-text-sm) var(--wb-serif);color:var(--wb-muted)}.node.group{border:1px dashed var(--wb-edge);border-radius:var(--wb-radius-md);background:0 0}.node.group>.card,.node.group:hover>.card{background:0 0;border-color:#0000;height:30px;padding:0 10px}path{fill:none}.e-tree{stroke:var(--wb-edge);stroke-width:1.25px}.e-poly{stroke:var(--wb-muted);stroke-width:1.4px;stroke-dasharray:6 4}.e-rel{stroke:var(--wb-accent);stroke-width:1.7px;stroke-dasharray:.5 4.5;stroke-linecap:round;opacity:.75}.e-hot{stroke-width:2.4px;opacity:1}.e-tree.e-hot{stroke:var(--wb-fg);stroke-width:1.8px}.dim .e-rel:not(.e-hot),.dim .e-poly:not(.e-hot){opacity:.22}.legend{background:color-mix(in srgb, var(--wb-surface) 85%, transparent);border:1px solid var(--wb-border);border-radius:var(--wb-radius-lg);box-shadow:var(--wb-shadow-sm);-webkit-backdrop-filter:blur(8px);font:var(--wb-text-xs) var(--wb-mono);color:var(--wb-muted);flex-wrap:wrap;gap:6px 14px;padding:7px 10px;display:flex;position:absolute;bottom:12px;left:12px}.legend span{align-items:center;gap:6px;display:inline-flex}.legend svg{width:26px;height:8px;overflow:visible}.minimap{background:color-mix(in srgb, var(--wb-surface) 88%, transparent);border:1px solid var(--wb-border);border-radius:var(--wb-radius-md);width:160px;height:110px;box-shadow:var(--wb-shadow-lg);cursor:pointer;touch-action:none;position:absolute;bottom:56px;left:12px;overflow:hidden}.minimap[hidden]{display:none}.minimap .mark{fill:var(--wb-edge);fill-opacity:.55}.minimap .outline{fill:none;stroke:var(--wb-edge);stroke-width:1px;vector-effect:non-scaling-stroke}.minimap .frame{fill:color-mix(in srgb, var(--wb-accent) 14%, transparent);stroke:var(--wb-accent);stroke-width:1px;vector-effect:non-scaling-stroke}.zoom{background:var(--wb-surface);border:1px solid var(--wb-border);border-radius:var(--wb-radius-lg);box-shadow:var(--wb-shadow-lg);align-items:center;gap:2px;padding:2px;display:flex;position:absolute;bottom:12px;right:12px}.zoom button{border-radius:var(--wb-radius-md);color:var(--wb-muted);width:var(--wb-control-h);height:var(--wb-control-h);font-size:var(--wb-text-lg);cursor:pointer;transition:background-color var(--wb-dur-fast) var(--wb-ease), color var(--wb-dur-fast) var(--wb-ease);background:0 0;border:0}.zoom button:hover{background:var(--wb-surface-hover);color:var(--wb-fg)}.zoom output{text-align:center;min-width:46px;font:var(--wb-text-xs) var(--wb-mono);color:var(--wb-muted);font-variant-numeric:tabular-nums}@media (prefers-reduced-motion:reduce){.world.ease,.node{transition:none}}", Xn = "http://www.w3.org/2000/svg", Zn = [
	"nested",
	"compact",
	"layered"
], Qn = 150, $n = 8, er = "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4\"/><circle cx=\"12\" cy=\"12\" r=\"2.5\"/></svg>", tr = "\n<div class=\"stage\" part=\"stage\">\n  <div class=\"world\">\n    <svg class=\"under\" aria-hidden=\"true\"></svg>\n    <div class=\"nodes\" role=\"tree\"></div>\n    <svg class=\"over\" aria-hidden=\"true\"></svg>\n  </div>\n</div>\n<div class=\"legend\" aria-hidden=\"true\">\n  <span><svg><path class=\"e-tree\" d=\"M0,4H26\"/></svg><b>narrower</b></span>\n  <span><svg><path class=\"e-poly\" d=\"M0,4H26\"/></svg><b>2nd broader</b></span>\n  <span><svg><path class=\"e-rel\" d=\"M1,4H26\"/></svg><b>related</b></span>\n</div>\n<svg class=\"minimap\" aria-hidden=\"true\" hidden><path class=\"mark outline\"/><path class=\"mark\"/><rect class=\"frame\"/></svg>\n<div class=\"zoom\">\n  <button class=\"zout\" aria-label=\"Zoom out\" title=\"Zoom out\">−</button>\n  <output class=\"zlvl\">100%</output>\n  <button class=\"zin\" aria-label=\"Zoom in\" title=\"Zoom in\">+</button>\n</div>", Q = (e) => e.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"), nr = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
function rr(e) {
	if (!e) return "";
	let t = e.trim(), n = t.search(/[.!?](\s|$)/), r = n >= 0 ? t.slice(0, n + 1) : t;
	return r.length > 160 ? r.slice(0, 159).trimEnd() + "…" : r;
}
function ir(e) {
	return e ? e.endsWith("ObjectProperty") || e.endsWith("AnnotationProperty") ? " k-property" : e.endsWith("DatatypeProperty") ? " k-datatype" : e.endsWith("NamedIndividual") ? " k-individual" : "" : "";
}
var ar = (e) => e.iri ? `<span class="t${e.unlabelled ? " iri" : ""}" data-go="${Q(e.iri)}">${Q(e.text)}</span>` : e.kw ? `<i>${Q(e.text)}</i>` : Q(e.text);
function or(e) {
	return "<div class=\"rows\">" + e.map((t, n) => {
		let r = n > 0 && t.kind !== e[n - 1].kind ? " brk" : "", i = t.kind === "property" && t.tail.length ? [{
			text: "→",
			kw: !0
		}, ...t.tail] : t.tail;
		return `<div class="r r-${t.kind}${r}" title="${Q(ye([t.head, ...i]))}"><span class="rh">${ar(t.head)}</span>${i.length ? `<span class="rt">${ve(i, ar)}</span>` : ""}</div>`;
	}).join("") + "</div>";
}
var sr = null, cr = (e, t, n, r) => (sr ??= document.createElement("canvas").getContext("2d"), sr ? (sr.font = `${n} ${t}px ${r ? Rn.mono : Rn.sans}`, sr.measureText(e).width) : e.length * t * .56), lr = class extends HTMLElement {
	static observedAttributes = [
		"view",
		"related",
		"src",
		"filter"
	];
	#e;
	#t;
	#n;
	#r;
	#i;
	#a;
	#o;
	#s;
	#c;
	#l;
	#u;
	#d;
	#f;
	#p = null;
	#m = "nested";
	#h = !1;
	#g = /* @__PURE__ */ new Set();
	#_;
	#v = [];
	#y = /* @__PURE__ */ new Map();
	#b = /* @__PURE__ */ new Map();
	#x = /* @__PURE__ */ new Map();
	#S = null;
	#C = null;
	#w = {
		x: 0,
		y: 0,
		k: 1
	};
	#T = 0;
	#E = 0;
	#D = 0;
	#O = !1;
	#k = !1;
	#A = null;
	#j = !1;
	#M = {
		w: 0,
		h: 0
	};
	#N = 0;
	#P;
	#F = "";
	#I = !1;
	#L = null;
	#R = /* @__PURE__ */ new Set();
	#z = -1;
	#B = /* @__PURE__ */ new Map();
	constructor() {
		super(), this.#e = this.attachShadow({ mode: "open" }), this.#e.innerHTML = `<style>${Jn}\n${Yn}</style>${tr}`;
		let e = (e) => this.#e.querySelector(e);
		this.#t = e(".stage"), this.#n = e(".world"), this.#r = e(".nodes"), this.#i = e(".under"), this.#a = e(".over"), this.#o = e(".zlvl"), this.#s = e(".minimap"), this.#c = e(".minimap .mark:not(.outline)"), this.#l = e(".minimap .outline"), this.#u = e(".minimap .frame"), e(".zin").onclick = () => this.#de(1.25), e(".zout").onclick = () => this.#de(.8), this.#pe(), this.#K(), this.#oe(), new ResizeObserver(() => this.#fe()).observe(this.#t), document.fonts?.addEventListener("loadingdone", () => {
			this.#B.clear(), this.#re();
		});
	}
	attributeChangedCallback(e, t, n) {
		e === "view" && n && Zn.includes(n) && (this.view = n), e === "related" && (this.related = n !== null), e === "src" && n && this.#V(n), e === "filter" && (this.filter = n ?? "");
	}
	async #V(e) {
		let [t, { parseTurtle: n }] = await Promise.all([fetch(e).then((e) => e.text()), Promise.resolve().then(() => ur)]);
		this.tree = fe(n(t, { baseIRI: new URL(e, location.href).href }));
	}
	get tree() {
		return this.#d;
	}
	set tree(e) {
		this.#d = e, this.#p = null, this.#H(e, e ? e.root : null);
	}
	get focused() {
		return this.#p;
	}
	focusOn(e) {
		let t = this.#d;
		if (!t) return;
		let n = e && e !== t.root && t.nodes.has(e) && !t.nodes.get(e).collection ? e : null;
		n !== this.#p && (this.#p = n, this.#H(n ? ge(t, n) : t, n ?? t.root), this.dispatchEvent(new CustomEvent("focus", {
			detail: { id: n },
			bubbles: !0,
			composed: !0
		})));
	}
	get view() {
		return this.#m;
	}
	set view(e) {
		e !== this.#m && (this.#m = e, this.#Z(!0));
	}
	get related() {
		return this.#h;
	}
	set related(e) {
		this.#h = e, this.#re();
	}
	get selected() {
		return this.#S;
	}
	get expanded() {
		return [...this.#g];
	}
	set expanded(e) {
		let t = this.#f;
		t && (this.#g = /* @__PURE__ */ new Set([t.root, ...e.filter((e) => t.nodes.has(e))]), this.#Z(!0));
	}
	get expandedDepth() {
		let e = this.#f;
		if (!e) return 0;
		let t = e.nodes.get(e.root).depth, n = Math.max(0, ...e.order.map((n) => e.nodes.get(n).depth - t)), r = 0;
		for (let t = 1; t <= n && [...Te(e, t)].filter((t) => !e.nodes.get(t).collection).every((e) => this.#g.has(e)); t++) r = t;
		return r;
	}
	set legend(e) {
		this.#e.querySelectorAll(".legend b").forEach((t, n) => {
			t.textContent = e[n];
		});
	}
	select(e) {
		this.#S = e, this.#b.forEach((t, n) => t.classList.toggle("sel", n === e)), this.#re(), this.#te();
	}
	async reveal(e) {
		this.#U(e);
		let t = this.#f;
		if (t?.nodes.has(e)) {
			for (let n = t.nodes.get(e).parent; n; n = t.nodes.get(n).parent) this.#g.add(n);
			this.select(e), this.#W(), await this.#Z(!1), this.#le(e);
		}
	}
	async showPosition(e) {
		this.#U(e);
		let t = this.#f;
		if (t?.nodes.has(e)) {
			this.#g = /* @__PURE__ */ new Set([t.root]);
			for (let n = t.nodes.get(e).parent; n; n = t.nodes.get(n).parent) this.#g.add(n);
			t.nodes.get(e).kids.length && this.#g.add(e), this.select(e), this.#W(), await this.#Z(!0);
		}
	}
	expandAll() {
		this.#f && (this.#g = we(this.#f), this.#W(), this.#Z(!0));
	}
	collapseAll() {
		this.#f && (this.#g = /* @__PURE__ */ new Set([this.#f.root]), this.#W(), this.#Z(!0));
	}
	expandToDepth(e) {
		this.#f && (this.#g = /* @__PURE__ */ new Set([this.#f.root, ...Te(this.#f, e)]), this.#W(), this.#Z(!0));
	}
	toggle(e) {
		let t = this.#f?.nodes.get(e);
		t?.kids.length && !t.collection && (this.#g.has(e) ? this.#g.delete(e) : this.#g.add(e), this.#W(), this.#Z(!1));
	}
	fit() {
		this.#ce();
	}
	get filter() {
		return this.#F;
	}
	set filter(e) {
		e !== this.#F && (this.#F = e, this.#Q(), this.#$());
	}
	get filterDefinitions() {
		return this.#I;
	}
	set filterDefinitions(e) {
		this.#I = e, this.#Q(), this.#$();
	}
	get filterMatches() {
		return this.#L && this.#f ? this.#f.order.filter((e) => this.#L.has(e)) : [];
	}
	expandToMatches() {
		if (!this.#f || !this.#L?.size) return;
		let e = this.#f;
		this.#g = /* @__PURE__ */ new Set([e.root]);
		for (let t of this.#L.keys()) for (let n = e.nodes.get(t).parent; n; n = e.nodes.get(n).parent) this.#g.add(n);
		this.#W(), this.#Z(!0);
	}
	async nextMatch(e = 1) {
		let t = this.filterMatches;
		if (!t.length) return null;
		this.#z = (this.#z + e + t.length) % t.length;
		let n = t[this.#z];
		return await this.reveal(n), this.dispatchEvent(new CustomEvent("select", {
			detail: { id: n },
			bubbles: !0,
			composed: !0
		})), n;
	}
	toSVG(e = {}) {
		return !this.#f || !this.#_ ? "" : qn(this.#f, this.#_, {
			showRelated: this.#h,
			measure: cr,
			...e
		});
	}
	#H(e, t) {
		cancelAnimationFrame(this.#E), this.#f = e, this.#g = e ? Ee(e) : /* @__PURE__ */ new Set(), this.#S = t, this.#C = null, this.#y.clear(), this.#_ = void 0, this.#v = [], this.#P = void 0, this.#B.clear(), this.#k = !1, this.#G(), this.#Q(), this.#Z(!0);
	}
	#U(e) {
		this.#p && !this.#f?.nodes.has(e) && this.#d?.nodes.has(e) && this.focusOn(null);
	}
	#W() {
		this.dispatchEvent(new CustomEvent("expand", {
			detail: { ids: [...this.#g] },
			bubbles: !0,
			composed: !0
		}));
	}
	#G() {
		this.#r.replaceChildren(), this.#i.replaceChildren(), this.#a.replaceChildren(), this.#b.clear(), this.#x.clear();
		let e = this.#f, t = this.#d;
		if (!e || !t) return;
		let n = e.nodes.get(e.root).depth, r = !this.#p && t.nodes.get(t.root).kids.length > $n, i = (e) => {
			if (!r) return;
			let n = e, i = A(t, e);
			for (; i && i !== t.root;) n = i, i = A(t, i);
			return i && n !== e ? t.nodes.get(n).label : void 0;
		}, a = document.createDocumentFragment();
		for (let r of e.order) {
			let o = e.nodes.get(r), s = o.concept, c = r === e.root, l = o.depth - n, u = !!o.collection, d = document.createElement("div");
			if (d.className = "node" + (c ? " root" : "") + (l === 1 ? " top" : "") + (o.unlabelled ? " nolabel" : "") + (u ? " array" : "") + (s?.deprecated ? " deprecated" : ""), d.dataset.id = r, d.tabIndex = -1, d.setAttribute("role", u ? "group" : "treeitem"), d.setAttribute("aria-label", o.label), d.style.setProperty("--branch", o.branch < 0 ? "var(--wb-fg)" : `var(--wb-b${o.branch % $n})`), d.style.setProperty("--tint", `${Math.min(4 + l * 3, 16)}%`), u) d.innerHTML = `<div class="card" title="${Q(o.label)}"><div class="txt"><div class="ln"><div class="lbl">${Q(o.label)}</div></div></div></div>`;
			else {
				let e = i(r);
				e && (d.dataset.branchLabel = e);
				let n = [
					e,
					o.sub,
					o.note
				].filter(Boolean).join(" · "), a = rr(s?.definition), l = A(t, r), u = s ? s.broader.filter((e) => e !== l && t.nodes.has(e)) : [], f = (s?.external ? `<span class="ext" title="Defined in ${Q(s.external)}">${Q(s.external)}</span>` : "") + (u.length ? `<span class="pill" title="Also under: ${Q(u.map((e) => t.nodes.get(e).label).join(", "))}">+${u.length} broader</span>` : "");
				d.innerHTML = `<div class="card" title="${Q(o.label + (a ? `\n${a}` : ""))}"><span class="dot${ir(s?.kind)}"></span><div class="txt"><div class="ln"><div class="lbl">${Q(o.label)}</div>${f}${o.note ? `<span class="rnote">${Q(o.note)}</span>` : ""}</div><div class="sub">${Q(n)}</div></div>` + (o.missing?.length ? `<span class="warn" title="Missing: ${Q(o.missing.join(", "))}">${o.missing.length}</span>` : "") + "<span class=\"hits\" hidden></span>" + (o.kids.length ? `<button class="kids" tabindex="-1"><span class="plus">+${o.kids.length}</span><span class="minus" aria-hidden="true">−</span></button>` : "") + (o.kids.length && !c ? `<button class="focus" tabindex="-1" title="Focus on this concept" aria-label="Focus on this concept">${er}</button>` : "") + "</div>" + (o.rows?.length ? or(o.rows) : "");
			}
			a.appendChild(d), this.#b.set(r, d);
		}
		this.#r.appendChild(a), this.select(this.#S);
	}
	#K() {
		let e = (e) => e.target.closest(".node");
		this.#r.addEventListener("click", (t) => {
			let n = e(t);
			if (!n || this.#j) return;
			let r = n.dataset.id, i = t.target, a = i.closest("[data-go]")?.dataset.go;
			if (i.closest(".kids")) this.toggle(r);
			else if (i.closest(".focus")) this.focusOn(r);
			else if (a) this.#Y(a);
			else if (this.#f?.nodes.get(r)?.collection) {
				let e = A(this.#f, r);
				e && this.#X(e);
			} else this.#X(r);
		}), this.#r.addEventListener("dblclick", (t) => {
			let n = e(t);
			if (!n || t.target.closest(".kids, .focus, [data-go]")) return;
			let r = n.dataset.id, i = this.#f?.nodes.get(r);
			i && i.kids.length && !i.collection && r !== this.#f.root && (t.preventDefault(), this.focusOn(r));
		}), this.#r.addEventListener("keydown", (t) => {
			let n = e(t);
			n && (t.key === "Enter" && (t.preventDefault(), this.#X(n.dataset.id)), t.key === " " && (t.preventDefault(), this.toggle(n.dataset.id)));
		}), this.addEventListener("keydown", (e) => {
			e.key === "Escape" && this.#p && (e.preventDefault(), this.focusOn(null));
		}), this.#r.addEventListener("pointerover", (t) => {
			let n = this.#q(e(t)?.dataset.id ?? null);
			n !== this.#C && (this.#C = n, this.#re(), this.#te());
		}), this.#r.addEventListener("pointerleave", () => {
			this.#C = null, this.#re(), this.#te();
		});
	}
	#q(e) {
		let t = this.#f;
		return !t || !e || e === t.root || t.nodes.get(e)?.collection ? null : e;
	}
	#J(e) {
		let t = this.#B.get(e);
		if (t === void 0) {
			let n = this.#f.nodes.get(e);
			t = n.unlabelled ? cr(n.label, q["2xs"], 400, !0) : cr(n.label, q.sm, 400, !1), this.#B.set(e, t);
		}
		return t;
	}
	async #Y(e) {
		this.#d?.nodes.has(e) && await this.reveal(e), this.dispatchEvent(new CustomEvent("select", {
			detail: { id: e },
			bubbles: !0,
			composed: !0
		}));
	}
	#X(e) {
		this.select(e), this.dispatchEvent(new CustomEvent("select", {
			detail: { id: e },
			bubbles: !0,
			composed: !0
		}));
	}
	async #Z(e) {
		let t = this.#f;
		if (!t) {
			this.#_ = void 0, this.#v = [], this.#ie();
			return;
		}
		let n = ++this.#D, r = this.#t.getBoundingClientRect(), i = r.width && r.height ? r.width / r.height : 1.6, a = await Fe(this.#m, t, this.#g, { aspect: i });
		n === this.#D && t === this.#f && (this.#_ = a, this.#v = Ie(t, a), this.#ne(), this.#$(), e && this.#ce());
	}
	#Q() {
		let e = this.#f;
		if (this.#z = -1, this.#R = /* @__PURE__ */ new Set(), !e || !this.#F.trim()) this.#L = null;
		else {
			this.#P ??= new Tt(e), this.#L = new Map(this.#P.search(this.#F, { definitions: this.#I }).map((e) => [e.id, e]));
			for (let t of this.#L.keys()) for (let n = t; n && !this.#R.has(n); n = e.nodes.get(n).parent) this.#R.add(n);
			this.dispatchEvent(new CustomEvent("filter", { detail: {
				query: this.#F,
				count: this.#L.size
			} }));
		}
	}
	#$() {
		let e = this.#f, t = this.#_;
		if (!e) return;
		let n = this.#L !== null, r = /* @__PURE__ */ new Map();
		if (n && t) {
			for (let n of this.#L.keys()) if (!t.visible.has(n)) {
				let i = N(e, t.visible, n);
				r.set(i, (r.get(i) ?? 0) + 1);
			}
		}
		for (let [t, i] of this.#b) {
			let a = this.#L?.get(t);
			i.classList.toggle("hit", !!a), i.classList.toggle("dim", n && !this.#R.has(t));
			let o = i.querySelector(".hits");
			if (o) {
				let e = r.get(t) ?? 0;
				o.hidden = !e, o.textContent = String(e), o.title = `${e} matching concept${e === 1 ? "" : "s"} inside`;
			}
			let s = i.querySelector(".lbl"), c = e.nodes.get(t).label, l = a ? Et(c, a.labelTerms) : [], u = l.join(";");
			if (s.dataset.marks !== u) {
				s.dataset.marks = u;
				let e = "", t = 0;
				for (let [n, r] of l) e += Q(c.slice(t, n)) + `<mark>${Q(c.slice(n, r))}</mark>`, t = r;
				s.innerHTML = e + Q(c.slice(t));
			}
		}
		this.#re(), this.#te();
	}
	#ee(e) {
		let t = this.#f, n = /* @__PURE__ */ new Set(), r = A(t, e);
		r && r !== t.root && n.add(r);
		for (let r of he(t, e)) n.add(r);
		for (let [r, i] of t.poly) r === e ? n.add(i) : i === e && n.add(r);
		for (let [r, i] of t.related) r === e ? n.add(i) : i === e && n.add(r);
		return n;
	}
	#te() {
		let e = this.#f, t = this.#_;
		if (!e || !t) return;
		let n = this.#C ?? this.#q(this.#S), r = /* @__PURE__ */ new Set();
		if (n) {
			r.add(n);
			for (let i of this.#ee(n)) {
				let a = N(e, t.visible, i);
				a !== n && !Ce(e, a, n) && r.add(a);
			}
		}
		let i = /* @__PURE__ */ new Set();
		if (n && t.view === "nested") for (let t of r) for (let n = e.nodes.get(t).parent; n; n = e.nodes.get(n).parent) i.add(n);
		for (let [e, t] of this.#b) t.classList.toggle("lit", r.has(e)), t.classList.toggle("far", !!n && !r.has(e) && !i.has(e));
	}
	#ne() {
		let e = this.#f, t = this.#_;
		cancelAnimationFrame(this.#E);
		let n = /* @__PURE__ */ new Map(), r = /* @__PURE__ */ new Map();
		for (let i of e.order) {
			let a = this.#b.get(i), o = e.nodes.get(i), s = !!o.collection, c = t.visible.has(i), l = t.boxes.get(c ? i : N(e, t.visible, i)), u = c ? {
				x: l.x,
				y: l.y,
				w: l.w,
				h: l.h,
				o: 1
			} : {
				x: l.x,
				y: l.y,
				w: Math.min(l.w, 188),
				h: Math.min(l.h, 50),
				o: 0
			}, d = this.#y.get(i);
			if (!d) d = { ...u };
			else if (d.o < .05 && c) {
				let e = this.#y.get(o.parent) ?? u;
				d = {
					x: e.x,
					y: e.y,
					w: 188,
					h: Math.min(u.h, 50),
					o: 0
				};
			}
			n.set(i, d), r.set(i, u), a.classList.toggle("ghost", !c), a.style.visibility = "", a.tabIndex = c && !s ? 0 : -1;
			let f = c ? t.boxes.get(i).shape : void 0;
			a.classList.toggle("box", f === "box"), a.classList.toggle("row", f === "row"), a.classList.toggle("group", f === "group"), a.classList.toggle("carded", c && t.view === "nested" && o.rows !== void 0);
			let p = this.#g.has(i) || s, m = o.kids.length;
			if (a.classList.toggle("open", p), a.classList.toggle("stacked", c && !p && m > 0 && f === "card"), m && !s) {
				a.setAttribute("aria-expanded", String(p));
				let e = a.querySelector(".kids");
				e.title = p ? "Hide narrower concepts" : `Show ${m} narrower concept${m === 1 ? "" : "s"}`, e.setAttribute("aria-label", e.title);
			}
		}
		let i = nr() ? 0 : 200, a = performance.now(), o = (s) => {
			let c = i ? Math.min(1, (s - a) / i) : 1, l = 1 - (1 - c) ** 3;
			for (let t of e.order) {
				let e = n.get(t), i = r.get(t), a = {
					x: e.x + (i.x - e.x) * l,
					y: e.y + (i.y - e.y) * l,
					w: e.w + (i.w - e.w) * l,
					h: e.h + (i.h - e.h) * l,
					o: e.o + (i.o - e.o) * l
				};
				this.#y.set(t, a);
				let o = this.#b.get(t);
				o.style.transform = `translate(${a.x}px,${a.y}px)`, o.style.width = `${a.w}px`, o.style.height = `${a.h}px`, o.style.opacity = String(a.o);
			}
			if (this.#re(), c < 1) this.#E = requestAnimationFrame(o);
			else {
				for (let n of e.order) t.visible.has(n) || (this.#b.get(n).style.visibility = "hidden");
				this.#ie();
			}
		};
		o(a);
	}
	#re() {
		let e = this.#_;
		if (!e) return;
		let t = this.#C ?? this.#q(this.#S), n = (e) => !!t && (e.src.includes(t) || e.a === t || e.b === t), r = this.#L, i = this.#R, a = (e) => !!r && (e.type === "tree" ? !(i.has(e.a) && i.has(e.b)) : !(r.has(e.src[0]) || r.has(e.src[1])));
		this.#a.classList.toggle("dim", !!t);
		let o = /* @__PURE__ */ new Map();
		for (let [t, n] of e.boxes) {
			let r = {
				...n,
				...this.#y.get(t)
			};
			n.shape === "row" && (r.w = Math.min(r.w, Le(this.#f, e, t, this.#J(t)))), o.set(t, r);
		}
		let s = /* @__PURE__ */ new Set();
		for (let t of this.#v) {
			let r = n(t);
			if (t.type === "rel" && !this.#h && !r || t.indirect && !r || !o.has(t.a) || !o.has(t.b)) continue;
			let i = this.#x.get(t.key);
			i || (i = document.createElementNS(Xn, "path"), this.#x.set(t.key, i), (t.type === "tree" ? this.#i : this.#a).appendChild(i)), i.setAttribute("d", Be(t, o, e.view, e.kinds)), i.setAttribute("class", `e-${t.type}${r ? " e-hot" : a(t) ? " e-dim" : ""}`), s.add(t.key);
		}
		for (let [e, t] of this.#x) s.has(e) || (t.remove(), this.#x.delete(e));
	}
	#ie() {
		let e = this.#_, t = this.#s;
		if (!e || e.visible.size <= Qn) {
			t.toggleAttribute("hidden", !0);
			return;
		}
		t.toggleAttribute("hidden", !1);
		let n = Infinity, r = Infinity, i = -Infinity, a = -Infinity, o = "", s = "";
		for (let t of e.visible) {
			let c = e.boxes.get(t);
			n = Math.min(n, c.x), r = Math.min(r, c.y), i = Math.max(i, c.x + c.w), a = Math.max(a, c.y + c.h);
			let l = `M${c.x},${c.y}h${c.w}v${c.h}h${-c.w}z`;
			c.shape === "box" || c.shape === "group" ? s += l : o += l;
		}
		t.setAttribute("viewBox", `${n - 8} ${r - 8} ${i - n + 16} ${a - r + 16}`), this.#c.setAttribute("d", o), this.#l.setAttribute("d", s), this.#ae();
	}
	#ae() {
		if (this.#s.hasAttribute("hidden")) return;
		let { w: e, h: t } = this.#M, { x: n, y: r, k: i } = this.#w;
		this.#u.setAttribute("x", String(-n / i)), this.#u.setAttribute("y", String(-r / i)), this.#u.setAttribute("width", String(e / i)), this.#u.setAttribute("height", String(t / i));
	}
	#oe() {
		let e = this.#s, t = !1, n = (t) => {
			let n = e.getScreenCTM();
			if (!n) return;
			let r = new DOMPoint(t.clientX, t.clientY).matrixTransform(n.inverse()), i = this.#t.getBoundingClientRect(), a = this.#w.k;
			this.#w = {
				k: a,
				x: i.width / 2 - r.x * a,
				y: i.height / 2 - r.y * a
			}, this.#se(!1);
		};
		e.addEventListener("pointerdown", (r) => {
			r.button === 0 && (r.preventDefault(), t = !0, e.setPointerCapture(r.pointerId), n(r));
		}), e.addEventListener("pointermove", (e) => {
			t && n(e);
		});
		let r = () => {
			t = !1;
		};
		e.addEventListener("pointerup", r), e.addEventListener("pointercancel", r);
	}
	#se(e) {
		let { x: t, y: n, k: r } = this.#w;
		this.#n.classList.toggle("ease", e && !nr());
		let i = window.devicePixelRatio || 1;
		this.#n.style.transform = `translate(${Math.round(t * i) / i}px,${Math.round(n * i) / i}px) scale(${r})`, this.#n.style.willChange = "transform", clearTimeout(this.#T), this.#T = window.setTimeout(() => {
			this.#n.style.willChange = "";
		}, e ? 500 : 150), this.#t.style.backgroundSize = `${20 * r}px ${20 * r}px`, this.#t.style.backgroundPosition = `${t}px ${n}px`, this.#o.value = `${Math.round(r * 100)}%`, this.#ae();
	}
	#ce() {
		let e = this.#_, t = this.#t.getBoundingClientRect();
		if (!e || !t.width || !t.height) {
			this.#O = !0;
			return;
		}
		this.#O = !1;
		let n = Infinity, r = Infinity, i = -Infinity, a = -Infinity;
		for (let t of e.visible) {
			let o = e.boxes.get(t);
			n = Math.min(n, o.x), r = Math.min(r, o.y), i = Math.max(i, o.x + o.w), a = Math.max(a, o.y + o.h);
		}
		let o = Math.max(.15, Math.min(1.1, (t.width - 64) / (i - n), (t.height - 64) / (a - r)));
		this.#w = {
			k: o,
			x: (t.width - (i - n) * o) / 2 - n * o,
			y: Math.max(32, (t.height - (a - r) * o) / 2) - r * o
		}, this.#k ? this.#se(!0) : (this.#se(!1), getComputedStyle(this.#n).transform, this.#k = !0);
	}
	#le(e) {
		let t = this.#_?.boxes.get(e);
		if (!t) return;
		let n = this.#t.getBoundingClientRect(), r = Math.max(this.#w.k, .8);
		this.#w = {
			k: r,
			x: n.width / 2 - (t.x + t.w / 2) * r,
			y: n.height / 3 - (t.y + 25) * r
		}, this.#se(!0);
	}
	#ue(e, t, n, r) {
		let { x: i, y: a, k: o } = this.#w, s = Math.min(2.5, Math.max(.15, o * n));
		this.#w = {
			k: s,
			x: e - (e - i) * (s / o),
			y: t - (t - a) * (s / o)
		}, this.#se(r);
	}
	#de(e) {
		let t = this.#t.getBoundingClientRect();
		this.#ue(t.width / 2, t.height / 2, e, !0);
	}
	#fe() {
		let e = this.#t.getBoundingClientRect();
		if (Math.abs(e.width - this.#M.w) < 2 && Math.abs(e.height - this.#M.h) < 2) return;
		let t = !this.#M.w;
		this.#M = {
			w: e.width,
			h: e.height
		}, this.#O || t ? this.#Z(!0) : (clearTimeout(this.#N), this.#N = window.setTimeout(() => {
			this.#m === "nested" ? this.#Z(!0) : this.#ae();
		}, 200));
	}
	#pe() {
		let e = this.#t;
		e.addEventListener("wheel", (t) => {
			t.preventDefault();
			let n = e.getBoundingClientRect();
			this.#ue(t.clientX - n.left, t.clientY - n.top, Math.exp(-t.deltaY * (t.ctrlKey ? .01 : .0015)), !1);
		}, { passive: !1 }), e.addEventListener("pointerdown", (e) => {
			e.button === 0 && (this.#A = {
				x: e.clientX,
				y: e.clientY,
				vx: this.#w.x,
				vy: this.#w.y,
				id: e.pointerId,
				on: !1
			}, this.#j = !1);
		}), e.addEventListener("pointermove", (t) => {
			let n = this.#A;
			if (!n) return;
			let r = t.clientX - n.x, i = t.clientY - n.y;
			!n.on && Math.hypot(r, i) > 4 && (n.on = !0, this.#j = !0, e.setPointerCapture(n.id), e.classList.add("panning")), n.on && (this.#w = {
				...this.#w,
				x: n.vx + r,
				y: n.vy + i
			}, this.#se(!1));
		});
		let t = () => {
			this.#A && (e.classList.remove("panning"), this.#A = null, setTimeout(() => {
				this.#j = !1;
			}, 0));
		};
		e.addEventListener("pointerup", t), e.addEventListener("pointercancel", t);
	}
};
customElements.get("wrybill-canvas") || customElements.define("wrybill-canvas", lr);
//#endregion
//#region ../../../../../tmp/claude-1000/s/164252618299/scratchpad/wrybill-9f78995/packages/core/src/n3.ts
var ur = /* @__PURE__ */ t({
	parseQuads: () => dr,
	parseTurtle: () => fr
});
function dr(e, t, n) {
	let r = {}, i = new Nn({
		...t ? { baseIRI: t } : {},
		...n ? { format: n } : {}
	}).parse(e, null, (e, t) => {
		r[e] = typeof t == "string" ? t : t.value;
	});
	return Object.keys(r).length && (i.prefixes = r), i;
}
function fr(e, t = {}) {
	let n;
	try {
		n = dr(e, t.baseIRI);
	} catch (e) {
		let t = e instanceof Error ? e.message : String(e), n = Number(t.match(/line (\d+)/)?.[1]) || void 0;
		throw new se(t.replace(/\s*on line \d+\.?/, "").replace(/\.$/, ""), n);
	}
	return le(n, n.prefixes ?? {}, t.lang ?? "en", t.style ?? "skos");
}
//#endregion
//#region src/catalog-canvas.ts
var $ = "http://www.w3.org/ns/dcat#", pr = "http://purl.org/dc/terms/", mr = "http://www.w3.org/2004/02/skos/core#", hr = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type", gr = "http://www.w3.org/2000/01/rdf-schema#label", _r = "https://example.org/asgs/catalog/def#inDemo";
function vr(e) {
	let t = [
		"B",
		"KB",
		"MB",
		"GB"
	], n = 0;
	for (; e >= 1e3 && n < t.length - 1;) e /= 1e3, n++;
	return `${e >= 100 || n === 0 ? Math.round(e) : e.toPrecision(2)} ${t[n]}`;
}
function yr(e, t, n = []) {
	let r = dr(e, t), i = /* @__PURE__ */ new Map();
	for (let e of r) {
		let t = e.object, n = t.termType === "NamedNode" ? {
			type: "uri",
			value: t.value
		} : t.termType === "BlankNode" ? {
			type: "bnode",
			value: t.value
		} : {
			type: "literal",
			value: t.value,
			...t.language ? { "xml:lang": t.language } : t.datatype ? { datatype: t.datatype.value } : {}
		}, r = i.get(e.subject.value) ?? [];
		r.push({
			p: {
				type: "uri",
				value: e.predicate.value
			},
			o: n
		}), i.set(e.subject.value, r);
	}
	let a = (e, t) => (i.get(e) ?? []).filter((e) => e.p.value === t).map((e) => e.o.value), o = (e, t) => a(e, t)[0], s = /* @__PURE__ */ new Map();
	for (let e of i.keys()) {
		let t = o(e, mr + "prefLabel") ?? o(e, gr) ?? o(e, pr + "title");
		t && s.set(e, t);
	}
	let c = [...i.keys()].find((e) => a(e, hr).includes(mr + "ConceptScheme")), l = (e, t) => ({
		iri: e,
		label: s.get(e) ?? e,
		altLabels: [],
		broader: [],
		narrower: [],
		related: [],
		schemes: [c],
		...t
	}), u = /* @__PURE__ */ new Map(), d = a(c, mr + "hasTopConcept");
	for (let e of d) u.set(e, l(e, { notation: o(e, mr + "notation") }));
	let f = [...i.keys()].filter((e) => a(e, hr).includes($ + "Dataset"));
	for (let e of f) {
		let t = o(e, $ + "theme");
		u.set(e, l(e, {
			broader: t ? [t] : [],
			definition: o(e, pr + "description")
		})), t && u.get(t)?.narrower.push(e);
	}
	let p = fe({
		schemes: [{
			iri: c,
			label: s.get(c) ?? c,
			topConcepts: d
		}],
		concepts: u,
		prefixes: {},
		languages: ["en"],
		quads: r
	}, c, { order: "notation" });
	p.nodes.get(p.root).sub = `${f.length} datasets`;
	let m = (e, t) => t ? [{
		kind: "restriction",
		head: { text: e },
		tail: [{ text: t }]
	}] : [];
	for (let e of f) {
		let t = p.nodes.get(e);
		if (!t) continue;
		let r = a(e, $ + "distribution").reduce((e, t) => e + Number(o(t, $ + "byteSize") ?? 0), 0), i = (t) => {
			let n = o(e, t);
			return n ? s.get(n) ?? n : void 0;
		};
		t.sub = "", t.rows = [
			...m("Publisher", i(pr + "publisher")),
			...m("Licence", i(pr + "license")),
			...m("Download", r ? vr(r) : void 0),
			...m("In the demo", o(e, _r))
		];
		let c = new Set(a(e, $ + "distribution")), l = /* @__PURE__ */ new Map();
		for (let e of n) c.has(e.source) && l.set(e.job ?? e.run, e.run);
		if (l.size) {
			let e = [];
			for (let [t, n] of l) e.push(...e.length ? [{
				text: ",",
				punct: !0
			}] : [], {
				text: t,
				iri: n
			});
			t.rows.push({
				kind: "individual",
				head: { text: "Processed by" },
				tail: e
			});
		}
	}
	return {
		tree: p,
		labels: s,
		describe: (e) => i.get(e) ?? []
	};
}
function br(e, t, n) {
	let r = document.createElement("wrybill-canvas");
	e.replaceChildren(r), r.view = "nested", r.tree = t.tree;
	let i = r.shadowRoot?.querySelector(".legend");
	return i && (i.style.display = "none"), r.expanded = [...t.tree.nodes.keys()], r.addEventListener("select", (e) => n(e.detail.id)), r;
}
//#endregion
export { vr as bytes, br as mount, yr as readCatalog };
