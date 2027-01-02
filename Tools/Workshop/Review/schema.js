"use strict";
const ORDER = "grok-review-order-v1";
const PROPOSAL = "grok-review-proposal-v1";
const categories = ["character", "prop", "vehicle", "world", "motion", "voice", "music", "ui"];
function requireValid(ok, message) { if (!ok) throw Error(message); }
function field(value, name, min = 1, max = 4000) {
    requireValid(typeof value === "string", "Expected text for " + name + ".");
    const text = value.trim();
    requireValid(text.length >= min && text.length <= max,
        min ? "Fill in " + name + " (" + max + " characters max)." : name + " is too long (" + max + " characters max).");
    return text;
}
function check(data, kind, subject) {
    requireValid(data && typeof data === "object" && !Array.isArray(data), "Expected a single JSON object.");
    requireValid(data.schema === kind, "Wrong file type. Export a fresh order.");
    const keys = kind === ORDER ? ["brief"] : ["description", "notes", "status"];
    requireValid(Object.keys(data).every(k => ["id", "schema", "category", "title", "orderId", ...keys].includes(k)),
        "Unexpected fields. Use the exact format in the request.");
    const { id, category } = data;
    const title = field(data.title, "title", 1, 120);
    requireValid(typeof id === "string" && /^[a-z0-9-]{1,64}$/.test(id) && categories.includes(category), "Unknown subject or category.");
    const orderId = data.orderId;
    requireValid(typeof orderId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(orderId),
        "Missing order reference. Issue a fresh order.");
    const head = { schema: kind, id, category, title, orderId };
    if (kind === ORDER) return { ...head, brief: field(data.brief, "brief") };
    requireValid(subject && subject.orderId === orderId, "Different order. Use the latest brief and request a fresh reply.");
    requireValid(data.status === "review" && id === subject.id && title === subject.title && category === subject.category,
        "This reply must match the open order and have review status.");
    return { ...head, status: "review", description: field(data.description, "proposal"), notes: field(data.notes, "notes", 0) };
}
function parse(raw, kind, subject) {
    let data;
    try { data = JSON.parse(raw); } catch { throw Error("Expected one JSON object without formatting or extra text."); }
    return check(data, kind, subject);
}
if (typeof module !== "undefined") module.exports = { ORDER, PROPOSAL, parse };
