import { describe, expect, it } from "bun:test";
import { join } from "node:path";

import { BIBLE_BOOKS } from "../src/shared/books";
import { containsHangul, romanizeHangul } from "../src/shared/hangul";
import { analyzeKoreanChapter, analyzeKoreanWord } from "../src/shared/korean-morphology";
import type { BookBibleData, LexiconMap } from "../src/shared/types";

const SAMPLE_LEXICON: LexiconMap = {
	어둡다: { gloss: "to be dark", pos: "adj" },
};

describe("korean-morphology", () => {
	it("decomposes particles, honorifics, irregulars, archaic endings, and resists noisy lexicon/prototype keys", () => {
		const t1 = analyzeKoreanWord("태초에", SAMPLE_LEXICON);
		expect(t1.lemma).toBe("태초");
		expect(t1.gloss).toContain("beginning");
		expect(t1.grammarNote).toContain("에");

		const t4 = analyzeKoreanWord("창조하시니라", SAMPLE_LEXICON);
		expect(t4.lemma).toBe("창조하다");
		expect(t4.gloss).toBe("to create");
		expect(t4.grammarNote).toContain("-시니라");

		// Prioritizes biblical stem + particle over noisy exact entry & ignores Object.prototype
		expect(analyzeKoreanWord("위에", { 위에: { gloss: "hereinbefore" } }).lemma).toBe("위");
		expect(analyzeKoreanWord("toString", SAMPLE_LEXICON).matched).toBe(false);
		expect(analyzeKoreanWord("constructor", SAMPLE_LEXICON).matched).toBe(false);

		// Long punctuation runs scan linearly (no ReDoS)
		const punctWord = analyzeKoreanWord(`${"(".repeat(2000)}하나님이${")".repeat(2000)}`);
		expect(punctWord.lemma).toBe("하나님");

		const noisyLexicon: LexiconMap = {
			하: { gloss: "Below" },
			죽: { gloss: "Rice porridge" },
			함: { gloss: "box" },
			사서: { gloss: "librarian" },
			여기: { gloss: "finicky" },
			어둡다: { gloss: "to be dark", pos: "adj" },
			용사: { gloss: "hero, soldier" },
		};
		for (const [surface, lemma] of [
			["만드시니라", "만들다"],
			["지으신", "짓다"],
			["들어도", "듣다"],
			["어두운", "어둡다"],
			["다닐찌라도", "다니다"],
			["멸망치", "멸망하다"],
			["함이라", "하다"],
			["죽은", "죽다"],
			["무를", "무르다"],
			["사서", "사다"],
			["불어", "불다"],
			["물어", "묻다"],
			["세워", "세우다"],
			["가져다가", "가지다"],
			["이름이시로다", "이름"],
			["용사시니", "용사"],
			["할찌니라", "하다"],
			["말찌니라", "말다"],
			["들을찌어다", "듣다"],
			["비취라", "비취다"],
		] as const) {
			expect(analyzeKoreanWord(surface, noisyLexicon).lemma).toBe(lemma);
		}
		expect(analyzeKoreanWord("여기", noisyLexicon).gloss).toBe("here");
	});

	it("builds deduplicated chapter footnotes, KRV grammar notes, and phonetic romanization", () => {
		const analysis = analyzeKoreanChapter(
			[
				{ verse: 1, text: "태초에 하나님이 천지를 창조하시니라" },
				{ verse: 3, text: "하나님이 가라사대 빛이 있으라 하시매 들을찌어다" },
			],
			SAMPLE_LEXICON,
		);
		const godEntry = analysis.footnotes.find((f) => f.lemma === "하나님");
		expect(godEntry?.verses).toEqual([1, 3]);
		expect(godEntry?.surfaceForms).toEqual(["하나님이"]);
		const mixedFormAnalysis = analyzeKoreanChapter(
			[
				{ verse: 1, text: "하나님이 태초에" },
				{ verse: 2, text: "하나님을" },
			],
			SAMPLE_LEXICON,
		);
		expect(
			mixedFormAnalysis.footnotes.find((f) => f.lemma === "하나님")?.grammarNote,
		).toBeUndefined();

		const grammarIds = analysis.grammarNotes.map((g) => g.id);
		for (const id of ["krv-sinira", "krv-garasadae", "krv-mae", "krv-jini"]) {
			expect(grammarIds).toContain(id);
		}

		expect(romanizeHangul("하나님이")).toBe("ha-na-ni-mi");
		expect(romanizeHangul("있으라")).toBe("i-sseu-ra");
		expect(romanizeHangul("없는")).toBe("eom-neun");
		expect(romanizeHangul("성령")).toBe("seong-nyeong");
		expect(romanizeHangul("좋다")).toBe("jo-ta");
		expect(romanizeHangul("좋소")).toBe("jo-sso");
		expect(romanizeHangul("읊는")).toBe("eum-neun");
		expect(romanizeHangul("할렐루야")).toBe("hal-lel-lu-ya");
		expect(romanizeHangul("갈릴리")).toBe("gal-lil-li");
		expect(romanizeHangul("말라")).toBe("mal-la");
		expect(romanizeHangul("붙여")).toBe("bu-chyeo");
		expect(romanizeHangul("닫혀")).toBe("da-chyeo");
		expect(romanizeHangul("묻히다")).toBe("mu-chi-da");
		expect(romanizeHangul("맏형")).toBe("ma-tyeong");
		expect(romanizeHangul("벧여시못")).toBe("be-dyeo-si-mot");
		expect(romanizeHangul("밝히")).toBe("bal-ki");
		expect(romanizeHangul("앉히다")).toBe("an-chi-da");
		expect(romanizeHangul("넓히다")).toBe("neol-pi-da");

		// New KRV grammar rules & false-positive exclusions
		const krvGrammarSample = analyzeKoreanChapter(
			[
				{
					verse: 1,
					text: "여호와께서는 들으소서 내가 아노라 이르거늘 무엇이뇨 이뿐 아니라 때까지니라 퍼지니라 싸매 브노니",
				},
				{ verse: 2, text: "주께 아뢰나이다" },
			],
			SAMPLE_LEXICON,
		);
		const sampleIds = new Map(krvGrammarSample.grammarNotes.map((g) => [g.id, g.examples]));
		for (const id of [
			"krv-kkeseo",
			"krv-soseo",
			"krv-nora",
			"krv-geoneul",
			"krv-nyo",
			"krv-naida",
		]) {
			expect(sampleIds.has(id)).toBe(true);
		}
		expect(sampleIds.get("krv-kkeseo")).toContain("여호와께서는");
		expect(sampleIds.get("krv-sinira") ?? []).not.toContain("아니라");
		expect(sampleIds.get("krv-jini") ?? []).not.toContain("때까지니라");
		expect(sampleIds.get("krv-jini") ?? []).not.toContain("퍼지니라");
		expect(sampleIds.get("krv-mae") ?? []).not.toContain("싸매");
		expect(sampleIds.get("krv-nora") ?? []).not.toContain("브노니");
	});

	it("handles phonological allomorphy, dual-POS entries, and representative biblical disambiguations", async () => {
		const rootDir = join(import.meta.dir, "..");
		const lexicon = (await Bun.file(
			join(rootDir, "public/data/lexicon.json"),
		).json()) as LexiconMap;

		for (const [surface, expected] of [
			["마시고", "마시다"],
			["입고", "입다"],
			["입을", "입"],
			["남아", "남다"],
			["들고", "들다"],
			["들으소서", "듣다"],
			["부음을", "붓다"],
			["도와", "돕다"],
			["자와", "자"],
			["것임이니라", "것"],
			["마옵소서", "말다"],
			["선", "서다"],
			["선을", "선"],
			["제자들에게", "제자"],
			["일렀으되", "이르다"],
			["썼고", "쓰다"],
			["여시고", "열다"],
			["두려워", "두렵다"],
			["아름다와", "아름답다"],
			["무엇이관대", "무엇"],
			["지나갔음이러라", "지나가다"],
			["마른", "마르다"],
			["마르다가", "마르다"],
			["세월을", "세월"],
			["열심으로는", "열심"],
			["침을", "침"],
			["다리는", "다리"],
			["나오니", "나오다"],
			["치리라", "치다"],
			["만나니라", "만나다"],
			["사시는", "살다"],
			["사심과", "살다"],
			["긴", "길다"],
			["빈", "비다"],
			["비는", "빌다"],
			["벨", "베다"],
			["쌌나니", "싸다"],
			["왔다", "오다"],
			["오너라", "오다"],
			["아니요", "아니다"],
			["자요", "자"],
			["자로다", "자"],
			["자라", "자"],
			["자라야", "자"],
			["하지", "하다"],
			["홀로", "홀로"],
			["주시라", "주"],
			["내신들", "내다"],
			["하였던들", "하다"],
			["조금인들", "조금"],
			["붙인바", "붙이다"],
			["하나인", "하나"],
			["길러", "기르다"],
			["전함을", "전하다"],
			["살만한", "살다"],
			["살것이라", "살다"],
			["말것이며", "말다"],
			["알까", "알다"],
			["안지라", "알다"],
			["만든바", "만들다"],
			["든지라", "들다"],
			["안즉", "알다"],
			["본바", "보다"],
			["한바", "하다"],
			["한것", "하다"],
			["할것", "하다"],
			["라가라", "라가"],
			["아니하였겠나이다", "아니하다"],
			["아니하였삽나이다", "아니하다"],
			["되었었음이니라", "되다"],
			["누구오니이까", "누구"],
			["하나님이심이니이다", "하나님"],
			["하나님이시니라", "하나님"],
			["안고", "안다"],
		] as const) {
			expect(analyzeKoreanWord(surface, lexicon).lemma).toBe(expected);
		}

		// Inline annotations attached without whitespace trim cleanly while preserving raw round-trip
		const selahTok = analyzeKoreanWord("하소서(셀라)", lexicon);
		expect(selahTok.word).toBe("하소서");
		expect(selahTok.lemma).toBe("하다");
		expect(`${selahTok.leadPunct}${selahTok.word}${selahTok.trailPunct}`).toBe("하소서(셀라)");

		const quoteTok = analyzeKoreanWord("성결」이라", lexicon);
		expect(quoteTok.word).toBe("성결");
		expect(`${quoteTok.leadPunct}${quoteTok.word}${quoteTok.trailPunct}`).toBe("성결」이라");

		for (const [surface, glossSub] of [
			["보좌에", "throne"],
			["공의를", "righteousness"],
			["그룹들이", "cherub"],
			["장사하고", "bury"],
			["이적을", "miracle"],
			["중수하였고", "repair"],
			["중수를", "weight"],
			["에서의", "Esau"],
			["등대와", "lampstand"],
			["우림과", "Urim"],
			["하감하시고", "look down"],
			["배설하고", "feast"],
			["삭도를", "razor"],
			["내소에", "inner sanctuary"],
			["비자가", "maidservant"],
			["오리를", "mile"],
			["상납이나", "tin"],
			["상납하고", "tribute"],
			["깨치려", "break"],
			["붙이시매", "deliver"],
		] as const) {
			expect(analyzeKoreanWord(surface, lexicon).gloss).toContain(glossSub);
		}
		expect(analyzeKoreanWord("누가", lexicon).pos).toBe("pronoun");
	});

	it("validates public lexicon formatting and 66-book Bible data integrity", async () => {
		const rootDir = join(import.meta.dir, "..");
		const lexicon = (await Bun.file(
			join(rootDir, "public/data/lexicon.json"),
		).json()) as LexiconMap;

		const lexiconFailures: string[] = [];
		for (const [key, entry] of Object.entries(lexicon)) {
			const openParens = entry.gloss.match(/\(/g)?.length ?? 0;
			const closeParens = entry.gloss.match(/\)/g)?.length ?? 0;
			if (
				!containsHangul(key) ||
				entry.gloss.length < 2 ||
				entry.pos === undefined ||
				entry.gloss.includes("`") ||
				/[“”]/.test(entry.gloss) ||
				containsHangul(entry.gloss) ||
				/^\d+$/.test(entry.gloss) ||
				(entry.pos === "verb" && !entry.gloss.startsWith("to ")) ||
				(entry.hanja !== undefined &&
					!/^[\u3400-\u9FFF\uF900-\uFAFF\uAC00-\uD7A3]+$/.test(entry.hanja)) ||
				/\b(sth|sb|what the hell|napoo|ejaculation|petuntse|sharpbelly|heavy water|license plate|aiding the enemy|realis adnominal|infinitive of)\b|\(English\)/i.test(
					entry.gloss,
				) ||
				openParens !== closeParens
			) {
				lexiconFailures.push(`${key}: ${JSON.stringify(entry)}`);
			}
		}
		expect(lexiconFailures).toEqual([]);

		async function validateBibleDir(dir: string): Promise<string[]> {
			const failures: string[] = [];
			for (const book of BIBLE_BOOKS) {
				const data = (await Bun.file(join(dir, `${book.usfm}.json`)).json()) as BookBibleData;
				for (let ch = 1; ch <= book.chapters; ch++) {
					const verses = data.chapters[String(ch)];
					if (!verses?.length) {
						failures.push(`${book.usfm} ${ch}: empty or missing`);
						continue;
					}
					for (const v of verses) {
						if (v.text.trim().length === 0) failures.push(`${book.usfm} ${ch}:${v.verse}: empty`);
					}
				}
			}
			return failures;
		}

		const localEsvDir = join(rootDir, ".cache/esv-local");
		const bibleFailures = [
			...(await validateBibleDir(join(rootDir, "public/data/bibles/krv"))),
			...((await Bun.file(join(localEsvDir, "GEN.json")).exists())
				? await validateBibleDir(localEsvDir)
				: []),
		];
		expect(bibleFailures).toEqual([]);

		// Regression: non-predicate nouns/adverbs must not trigger archaic ending grammar rules
		const gen1 = (await Bun.file(
			join(rootDir, "public/data/bibles/krv/GEN.json"),
		).json()) as BookBibleData;
		const gen1Mae = analyzeKoreanChapter(gen1.chapters["1"], lexicon).grammarNotes.find(
			(n) => n.id === "krv-mae",
		);
		expect(gen1Mae?.examples).not.toContain("열매");
		const rom16 = (await Bun.file(
			join(rootDir, "public/data/bibles/krv/ROM.json"),
		).json()) as BookBibleData;
		const rom16Notes = analyzeKoreanChapter(rom16.chapters["16"], lexicon).grammarNotes;
		expect(rom16Notes.find((n) => n.id === "krv-mae")?.examples ?? []).not.toContain("자매");
		expect(rom16Notes.find((n) => n.id === "krv-sinira")?.examples ?? []).not.toContain("뿐아니라");
	});
});
