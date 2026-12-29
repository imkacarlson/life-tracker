//#region supabase/functions/_shared/dailyHelpers.ts
const DAY_MS = 1440 * 60 * 1e3;
const toUtcDate = (value) => {
	const parsed = /* @__PURE__ */ new Date(`${value}T00:00:00Z`);
	return Number.isNaN(parsed.getTime()) ? null : parsed;
};
const toIsoDate = (date) => date.toISOString().slice(0, 10);
new RegExp(`\\b(january|february|march|april|august|september|october|november|december|june|july|jan|feb|mar|apr|may|jun|jul|aug|sept|sep|oct|nov|dec)\\b`, "i");
const parseDateToken = (monthValue, dayValue, yearValue, defaultYear) => {
	const month = Number(monthValue);
	const day = Number(dayValue);
	let year = defaultYear;
	if (yearValue) {
		const parsedYear = Number(yearValue);
		if (!Number.isFinite(parsedYear)) return null;
		year = yearValue.length === 2 ? 2e3 + parsedYear : parsedYear;
	}
	if (month < 1 || month > 12 || day < 1 || day > 31) return null;
	const date = new Date(Date.UTC(year, month - 1, day));
	if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
	return date;
};
const VALID_ISO_REGEX = /^(20\d\d)-\d\d-\d\d$/;
const parseValidIso = (value) => {
	if (typeof value !== "string") return null;
	const match = value.match(VALID_ISO_REGEX);
	if (!match) return null;
	const date = toUtcDate(value);
	if (!date || toIsoDate(date) !== value) return null;
	return {
		date,
		year: Number(match[1])
	};
};
const bucketForDate = (dueDate, todayDate) => {
	const diffDays = Math.floor((dueDate.getTime() - todayDate.getTime()) / DAY_MS);
	if (diffDays < 0) return "overdue";
	if (diffDays === 0) return "today";
	if (diffDays <= 2) return "soon";
	return "later";
};
const resolveFinalDate = (candidate, aiIso, today) => {
	const deterministic = toUtcDate(candidate.deterministicIso);
	if (!candidate.needsAiYear) return deterministic;
	const parsed = parseValidIso(aiIso);
	if (parsed) {
		const todayDate = toUtcDate(today);
		const currentYear = todayDate ? todayDate.getUTCFullYear() : parsed.year;
		const recombined = parseDateToken(String(candidate.month), String(candidate.day), String(parsed.year), currentYear);
		if (recombined) return recombined;
	}
	return deterministic;
};
const resolveFlaggedDate = (aiIso, _today) => {
	const parsed = parseValidIso(aiIso);
	return parsed ? parsed.date : null;
};
const parseDateResolutions = (text) => {
	const resolutions = /* @__PURE__ */ new Map();
	const flagged = [];
	let format = "empty";
	try {
		const trimmed = String(text || "").trim();
		let parsed = null;
		if (trimmed.startsWith("{")) parsed = JSON.parse(trimmed);
		else {
			const objStart = trimmed.indexOf("{");
			const objEnd = trimmed.lastIndexOf("}");
			if (objStart !== -1 && objEnd !== -1 && objEnd > objStart) parsed = JSON.parse(trimmed.slice(objStart, objEnd + 1));
		}
		if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
			format = "resolved";
			if (Array.isArray(parsed.resolutions)) for (const entry of parsed.resolutions) {
				if (!entry || typeof entry.cid !== "string") continue;
				const iso = typeof entry.iso_date === "string" ? entry.iso_date : null;
				const task = typeof entry.task === "string" ? entry.task : "";
				resolutions.set(entry.cid, {
					iso_date: iso,
					task
				});
			}
			if (Array.isArray(parsed.flagged)) for (const entry of parsed.flagged) {
				if (!entry || typeof entry.cid !== "string") continue;
				if (typeof entry.iso_date !== "string") continue;
				const task = typeof entry.task === "string" ? entry.task : "";
				flagged.push({
					cid: entry.cid,
					iso_date: entry.iso_date,
					task
				});
			}
		}
	} catch {
		resolutions.clear();
		flagged.length = 0;
		format = "empty";
	}
	return {
		resolutions,
		flagged,
		format
	};
};
const buildDaily = (candidates, parsed, cidToBlockId, cidToText, highlightedCids, today) => {
	const asap = [];
	const fyi = [];
	const feedback = [];
	const todayDate = toUtcDate(today);
	if (!todayDate) return {
		asap,
		fyi,
		feedback
	};
	const candidateCids = new Set(candidates.map((candidate) => candidate.cid));
	const place = (bucket, task, blockId) => {
		const isAsap = bucket === "overdue" || bucket === "today";
		const entry = {
			task,
			block_ids: [blockId],
			priority: isAsap ? "high" : "medium"
		};
		if (isAsap) asap.push(entry);
		else fyi.push(entry);
	};
	for (const candidate of candidates) {
		const blockId = cidToBlockId.get(candidate.cid);
		if (!blockId) continue;
		const resolution = parsed.resolutions.get(candidate.cid);
		const bucket = bucketForDate(resolveFinalDate(candidate, resolution?.iso_date ?? null, today), todayDate);
		if (bucket !== "overdue" && bucket !== "today" && bucket !== "soon") continue;
		const task = (resolution?.task?.trim() || cidToText.get(candidate.cid) || "").trim();
		if (!task) continue;
		place(bucket, task, blockId);
	}
	for (const entry of parsed.flagged) {
		const { cid } = entry;
		if (!highlightedCids.has(cid)) continue;
		if (candidateCids.has(cid)) continue;
		const blockId = cidToBlockId.get(cid);
		if (!blockId) continue;
		const flaggedDate = resolveFlaggedDate(entry.iso_date, today);
		if (!flaggedDate) continue;
		const bucket = bucketForDate(flaggedDate, todayDate);
		if (bucket !== "overdue" && bucket !== "today" && bucket !== "soon") continue;
		const task = (entry.task?.trim() || cidToText.get(cid) || "").trim();
		if (!task) continue;
		place(bucket, task, blockId);
		feedback.push(`Added from a highlighted date the parser couldn't read: "${task}"`);
	}
	return {
		asap,
		fyi,
		feedback
	};
};
//#endregion
//#region src/utils/navigationHelpers.js
const buildHash = ({ notebookId, sectionId, pageId, blockId }) => {
	const params = new URLSearchParams();
	if (notebookId) params.set("nb", notebookId);
	if (sectionId) params.set("sec", sectionId);
	if (pageId) params.set("pg", pageId);
	if (blockId) params.set("block", blockId);
	if (!params.size) return "";
	return `#${params.toString()}`;
};
//#endregion
//#region src/components/editor/templateHelpers.js
const hasMeaningfulTemplate = (doc) => {
	const content = Array.isArray(doc?.content) ? doc.content : [];
	if (content.length === 0) return false;
	if (content.length === 1 && content[0]?.type === "paragraph") {
		const text = (content[0].content || []).map((node) => node.text || "").join("").trim();
		const hasNonText = (content[0].content || []).some((node) => node.type && node.type !== "text" && node.type !== "hardBreak");
		return Boolean(text || hasNonText);
	}
	return true;
};
const isWhitespaceText = (value) => !value || value.trim().length === 0;
const isEmptyParagraphNode = (node) => {
	if (!node || node.type !== "paragraph") return false;
	const content = Array.isArray(node.content) ? node.content : [];
	if (content.length === 0) return true;
	return content.every((child) => {
		if (child.type === "hardBreak") return true;
		if (child.type === "text") return isWhitespaceText(child.text || "");
		return false;
	});
};
const trimTrailingEmptyParagraphs = (nodes) => {
	if (!Array.isArray(nodes)) return [];
	const trimmed = [...nodes];
	while (trimmed.length > 0 && isEmptyParagraphNode(trimmed[trimmed.length - 1])) trimmed.pop();
	return trimmed;
};
const getMergeableTemplateList = (nodes) => {
	const trimmed = trimTrailingEmptyParagraphs(nodes);
	if (trimmed.length === 0) return null;
	const lastIndex = trimmed.length - 1;
	const lastNode = trimmed[lastIndex];
	if (lastNode?.type !== "bulletList") return null;
	return {
		prefix: trimmed.slice(0, lastIndex),
		listNode: lastNode
	};
};
//#endregion
//#region src/components/editor/ai/dailyDocBuilders.js
const makePlaceholderListItem = () => ({
	type: "listItem",
	content: [{
		type: "paragraph",
		content: [{
			type: "text",
			text: "..."
		}]
	}]
});
const buildDailyListItems = (tasks, { notebookId, sectionId, sourcePageId }) => tasks.map((task) => {
	const content = [{
		type: "text",
		text: task.task
	}];
	if (task.block_ids?.length) task.block_ids.forEach((blockId, index) => {
		const href = buildHash({
			notebookId,
			sectionId,
			pageId: sourcePageId,
			blockId
		});
		content.push({
			type: "text",
			text: " "
		});
		content.push({
			type: "text",
			text: `[${index + 1}]`,
			marks: [{
				type: "link",
				attrs: {
					href,
					target: "_self"
				}
			}]
		});
	});
	return {
		type: "listItem",
		content: [{
			type: "paragraph",
			content
		}]
	};
});
const buildDailyRow = ({ label, tasks, extraNodes = [], linkContext }) => {
	const items = buildDailyListItems(tasks, linkContext);
	const content = [{
		type: "paragraph",
		content: [{
			type: "text",
			text: label,
			marks: [{ type: "bold" }]
		}]
	}];
	if (extraNodes.length) {
		const mergeInfo = getMergeableTemplateList(extraNodes);
		if (mergeInfo) {
			const mergedList = {
				...mergeInfo.listNode,
				content: [...mergeInfo.listNode.content || [], ...items]
			};
			content.push(...mergeInfo.prefix, mergedList);
			return {
				type: "tableRow",
				content: [{
					type: "tableCell",
					content
				}]
			};
		}
		content.push(...extraNodes);
	}
	content.push({
		type: "bulletList",
		content: items.length ? items : [makePlaceholderListItem()]
	});
	return {
		type: "tableRow",
		content: [{
			type: "tableCell",
			content
		}]
	};
};
const buildDailyInsertContent = ({ selectedDate, asapTasks, fyiTasks, templateNodes, warning, notebookId, sectionId, sourcePageId }) => {
	const linkContext = {
		notebookId,
		sectionId,
		sourcePageId
	};
	const heading = {
		type: "heading",
		attrs: { level: 2 },
		content: [{
			type: "text",
			text: selectedDate.toLocaleDateString("en-US", {
				month: "long",
				day: "numeric",
				year: "numeric"
			})
		}]
	};
	const table = {
		type: "table",
		content: [buildDailyRow({
			label: "ASAP",
			tasks: asapTasks,
			extraNodes: templateNodes,
			linkContext
		}), buildDailyRow({
			label: "FYI",
			tasks: fyiTasks,
			linkContext
		})]
	};
	const content = [heading];
	if (warning) content.push({
		type: "paragraph",
		content: [{
			type: "text",
			text: warning,
			marks: [{ type: "italic" }]
		}]
	});
	content.push(table);
	return content;
};
//#endregion
//#region scripts/agent-daily.js
function plan(snapshot, enrichment = {}) {
	const { rows, as_of } = snapshot;
	if (rows.some((row) => !row.block_id)) throw new Error("Unlinkable highlight. Check the source page.");
	return buildDaily(rows.flatMap((row) => row.candidate ? [row.candidate] : []), parseDateResolutions(JSON.stringify(enrichment)), new Map(rows.map((row) => [row.cid, row.block_id])), new Map(rows.map((row) => [row.cid, row.text])), new Set(rows.map((row) => row.cid)), as_of);
}
function run(node) {
	if (node.type === "hardBreak") return { break: true };
	if (node.type !== "text") throw new Error("Unsupported inline content");
	const result = { text: node.text };
	for (const mark of node.marks ?? []) if (mark.type === "link") {
		const params = new URLSearchParams(mark.attrs.href.slice(1));
		result.reference = {
			page_id: params.get("pg"),
			block_id: params.get("block")
		};
	} else result[mark.type] = true;
	return result;
}
function fragment({ type, attrs, content = [] }) {
	switch (type) {
		case "paragraph": return {
			type,
			runs: content.map(run)
		};
		case "heading": return {
			type,
			level: attrs.level,
			runs: content.map(run)
		};
		case "bulletList": return {
			type,
			items: content.map((item) => {
				const [first, ...rest] = item.content;
				if (first.type !== "paragraph") throw new Error("Invalid list item");
				return {
					runs: first.content?.map(run) ?? [],
					...rest.length && { blocks: rest.map(fragment) }
				};
			})
		};
		case "table": return {
			type,
			rows: content.map((row) => row.content.map((cell) => ({ blocks: cell.content.map(fragment) })))
		};
		default: throw new Error("Unsupported block " + type);
	}
}
function blocks(snapshot, { asap, fyi }) {
	const { as_of, template, id } = snapshot;
	if (!Array.isArray(template)) throw new Error("Request template=daily first");
	const allowed = new Set(snapshot.rows.map((row) => row.block_id));
	for (const task of [...asap, ...fyi]) if (!task.task?.trim() || task.block_ids?.some((key) => !key || !allowed.has(key))) throw new Error("Invalid task or source");
	const templateNodes = hasMeaningfulTemplate({ content: template }) ? template : [];
	if (!asap.length && !fyi.length && !templateNodes.length) return [];
	return buildDailyInsertContent({
		selectedDate: /* @__PURE__ */ new Date(as_of + "T12:00:00"),
		sourcePageId: id,
		asapTasks: asap,
		fyiTasks: fyi,
		templateNodes
	}).map(fragment);
}
//#endregion
export { blocks, plan };
