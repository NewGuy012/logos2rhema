import { BIBLICAL_GLOSSARY, detectKrvGrammarNotes } from "./biblical-glossary";
import {
	containsHangul,
	endsWithOpenAEoVowel,
	getFirstInitialConsonant,
	hasFinalConsonant,
	replaceLastFinalConsonant,
	restoreEuIrregularStem,
	startsWithOpenOVowel,
	stripLastFinalConsonant,
	uncontractVowelStem,
} from "./hangul";
import type {
	FootnoteVocabEntry,
	GlossToken,
	KrvGrammarNote,
	LexiconEntry,
	LexiconMap,
	VerseEntry,
} from "./types";

type CodaReq = "consonant" | "vowel" | "vowelOrRieul";

interface SuffixRule {
	suffix: string;
	note: string;
	kind: "particle" | "copula" | "verb";
	stemPatch?: string;
	codaReq?: CodaReq;
	allowExact?: boolean;
}

type RuleSpec = readonly [
	suffix: string,
	note: string,
	stemPatch?: string,
	codaReq?: CodaReq,
	allowExact?: boolean,
];

function toRules(kind: SuffixRule["kind"], specs: readonly RuleSpec[]): SuffixRule[] {
	return specs.map(([suffix, note, stemPatch, codaReq, allowExact]) => ({
		suffix,
		note,
		kind,
		stemPatch,
		codaReq,
		allowExact,
	}));
}

function withEuphonicRo(specs: readonly (readonly [tail: string, note: string])[]): RuleSpec[] {
	return specs.flatMap(([tail, note]): RuleSpec[] => [
		[`으${tail}`, note, undefined, "consonant"],
		[tail, note, undefined, "vowelOrRieul"],
	]);
}

const PARTICLE_RULES: readonly SuffixRule[] = toRules("particle", [
	["께로부터", "'from (honorific person)'"],
	["에게로부터", "'from (person)'"],
	["께서는", "honorific subject + topic"],
	["께서도", "honorific subject + 'also'"],
	["께서만", "honorific subject + 'only'"],
	["께로서", "'from (honorific person)'"],
	["께로", "'toward (honorific person)'"],
	["에게까지", "'even to (person)'"],
	["에게서는", "'from (person)' + topic"],
	["에게서도", "'from (person)' + 'also'"],
	["에게든지", "'to whomever / to any'"],
	["에게는", "'to (person)' + topic"],
	["에게도", "'to (person)' + 'also'"],
	["에게나", "'or to / even to (person)'"],
	["에게로", "'toward (person)'"],
	["에게서", "'from (person)'"],
	["게서", "'from (person)'"],
	["게로", "'toward (person)'"],
	["에서부터", "'from (place)'"],
	["에서든지", "'in/from wherever'"],
	["에서라도", "'even in/from'"],
	["에서는", "'in/from' + topic"],
	["에서도", "'in/from' + 'also'"],
	["에서만", "'only in/from'"],
	["에서야", "'only in/at/from'"],
	["에까지", "'up to / even to'"],
	["에든지", "'in/at whatever'"],
	["에야", "'only at/in'"],
	["에나", "'even at/in / or at'"],
	["에와", "'and in/at'"],
	["에라", "'at/in' + emphatic"],
	["에라도", "'even at/in'"],
	["서부터", "'from (place)'"],
	["서도", "'from (place)' + 'also'"],
	["서는", "'from (place)' + topic"],
	...withEuphonicRo([
		["로부터", "'from'"],
		["로든지", "'whether by / by any'"],
		["로라도", "'even by'"],
		["로는", "'with/toward' + topic"],
		["로도", "'with/toward' + 'also'"],
		["로나", "'whether by / or by'"],
		["로만", "'only by/toward'"],
		["로써", "'by means of'"],
		["로서", "'as / in capacity of'"],
	]),
	["이든지", "'whether ... or / any'", undefined, "consonant"],
	["서든지", "'wherever / at any'"],
	["든지", "'whether ... or / any'", undefined, "vowel"],
	["이라도", "'even'", undefined, "consonant"],
	["라도", "'even'", undefined, "vowel"],
	["까지라도", "'even up to'"],
	["까지도", "'even up to'"],
	["까지는", "'up to' + topic"],
	["까지나", "'even up to'"],
	["부터는", "'from' + topic"],
	["대로는", "'according to' + topic"],
	["보다는", "'than' + topic"],
	["더러", "'to (person)' (KRV)"],
	["께서", "honorific subject marker"],
	["에서", "'in / at / from' (location)"],
	["에게", "'to / for' (person)"],
	["한테", "'to / from' (person)"],
	["으로", "'toward / by / as'", undefined, "consonant"],
	["부터", "'from / since'"],
	["까지", "'until / to / even'"],
	["대로", "'according to / as'"],
	["처럼", "'like / as'"],
	["보다", "'than'"],
	["마다", "'every / each'"],
	["밖에", "'except / only'"],
	["에도", "'in/at/to' + 'also'"],
	["에는", "'in/at/to' + topic"],
	["에만", "'only in/at/to'"],
	["이나", "'or / even / though'", undefined, "consonant"],
	["이여", "archaic vocative ('O ...')", undefined, "consonant"],
	["들", "plural marker"],
	["께", "'to' (honorific)"],
	["로", "'toward / by / as'", undefined, "vowelOrRieul"],
	["와", "'and / with'", undefined, "vowel"],
	["과", "'and / with'", undefined, "consonant"],
	["은", "topic marker", undefined, "consonant"],
	["는", "topic marker", undefined, "vowel"],
	["이", "subject marker", undefined, "consonant"],
	["가", "subject marker", undefined, "vowel"],
	["을", "object marker", undefined, "consonant"],
	["를", "object marker", undefined, "vowel"],
	["에", "'in / at / to'"],
	["의", "possessive ('of')"],
	["도", "'also / even'"],
	["만", "'only'"],
	["나", "'or / as for'", undefined, "vowel"],
	["야", "vocative / emphatic", undefined, "vowel"],
	["아", "vocative ('O ...')", undefined, "consonant"],
	["여", "archaic vocative ('O ...')", undefined, "vowel"],
]);

const NOMINALIZER_CASE_TAILS: readonly (readonly [tail: string, note: string])[] = [
	["이니이다", "nominalizer + polite 'is'"],
	["이니라", "nominalizer + 'is'"],
	["이라", "nominalizer + 'is'"],
	["이요", "nominalizer + 'is ... and'"],
	["이며", "nominalizer + 'is ... and'"],
	["은", "nominalizer + topic"],
	["을", "nominalizer + object"],
	["이", "nominalizer + subject"],
];

const NOMINALIZER_UM_TAILS: readonly RuleSpec[] = [
	...NOMINALIZER_CASE_TAILS.map(([tail, note]): RuleSpec => [`음${tail}`, note]),
	["음이로구나", "nominalizer + exclamatory"],
	["음이러라", "nominalizer + literary 'was'"],
	["음이더라", "nominalizer + observed 'was'"],
	["음이로다", "nominalizer + 'is indeed!'"],
	["음이어늘", "nominalizer + 'when / though'"],
	["음인지라", "nominalizer + 'because / since'"],
	["음인즉", "nominalizer + 'since / if'"],
	["음이여", "nominalizer + exclamatory"],
	["음으로", "nominalizer + 'by / through'"],
	["으므로", "'because'"],
	["음", "nominalizer"],
];

const BARE_COPULA_SPECS: readonly RuleSpec[] = [
	["로소이다", "'is indeed' (polite KRV)"],
	["니이다", "'is' (polite KRV declarative)"],
	["니이까", "'is it ...?' (polite KRV question)"],
	["리이까", "'shall ... be?' (polite KRV question)"],
	["니라", "'is' (declarative)"],
	["더라", "'was' (observed past)"],
	["로구나", "'is indeed!' (exclamatory)"],
	["로다", "'is indeed!' (exclamatory)"],
	["로라", "'am / is' (literary)"],
	["로되", "'though / is ... yet'"],
	["어니와", "'is indeed, yet'"],
	["어늘", "'when / though [it] is' (archaic KRV)"],
	["관대", "'what/who ... that' (archaic KRV)"],
	["시니이다", "-시- (hon.) + polite declarative"],
	["시니이까", "-시- (hon.) + polite question"],
	["시리이까", "-시- (hon.) + polite future question"],
	["시로소이다", "-시- (hon.) + 'is indeed'"],
	["시니라", "-시- (hon.) + declarative"],
	["시리라", "-시- (hon.) + 'shall be'"],
	["시로다", "-시- (hon.) + exclamatory"],
	["시며", "-시- (hon.) + 'is ... and'"],
	["시고", "-시- (hon.) + 'is ... and'"],
	["시매", "-시- (hon.) + 'since [it] is'"],
	["시되", "-시- (hon.) + 'though / is'"],
	["시니", "-시- (hon.) + 'because [it] is'"],
	["시요", "-시- (hon.) + 'is'"],
	["시라", "-시- (hon.) + declarative"],
	["시냐", "-시- (hon.) + question"],
	["시뇨", "-시- (hon.) + archaic question"],
	["시랴", "-시- (hon.) + rhetorical"],
	["심이니이다", "-시- (hon.) + nominalizer + polite 'is'"],
	["심이니라", "-시- (hon.) + nominalizer + 'is'"],
	["심이라", "-시- (hon.) + nominalizer + 'is'"],
	["심이요", "-시- (hon.) + nominalizer + 'is ... and'"],
	["심이며", "-시- (hon.) + nominalizer + 'is ... and'"],
	["며", "'is ... and'"],
	["요", "'is ... and'"],
	["라", "'is / called'"],
	["냐", "'is it ...?' (question)"],
	["뇨", "'is it ...?' (archaic KRV question)"],
	["랴", "'would it be ...?' (rhetorical)"],
];

// Rules that already contain the fused copula stem 이- (attach to consonant or vowel stems).
const COPULA_I_FUSED_SPECS: readonly RuleSpec[] = [
	["이리로다", "'will surely be!'"],
	["이리라", "'shall be' (declarative)"],
	["이리니", "'for ... shall be'"],
	["이러라", "'was / indeed' (literary)"],
	["인고로", "'because [it] is' (archaic KRV)"],
	["인지라", "'since [it] is'"],
	["인지", "'whether / what [it] is'"],
	["인데", "'is ... and/while'"],
	["인가", "'is it ...?' (question)"],
	["인고", "'what/is it ...?' (archaic KRV)"],
	["인즉", "'since/if [it] is' (archaic KRV)"],
	["인들", "'even if [it] is' (concessive)"],
	["이라서", "'because [it] is'"],
	["이라야", "'only if [it] is'"],
	["이면", "'if [it] is'"],
	["인줄", "'that [it] is'"],
	["이고", "'is ... and'"],
	["이니", "'because [it] is'"],
	["인", "'who/which is' (copula modifier)"],
];

const COPULA_NOMINALIZER_SPECS: readonly RuleSpec[] = [
	...NOMINALIZER_CASE_TAILS.map(([tail, note]): RuleSpec => [`임${tail}`, `copula ${note}`]),
	["임이여", "copula nominalizer + exclamatory"],
	["임이로다", "copula nominalizer + 'is indeed!'"],
	["임이니", "copula nominalizer + 'for / since'"],
];

const COPULA_BASE_ENDINGS: readonly SuffixRule[] = toRules("copula", [
	...BARE_COPULA_SPECS,
	...COPULA_I_FUSED_SPECS,
	...COPULA_NOMINALIZER_SPECS,
	["라야", "'only if [it] is'"],
	["러라", "'was / indeed' (literary)"],
]);

// Additional endings allowed only after an explicit peeled copula prefinal (이/이었/였/오).
const COPULA_PREFINAL_ONLY_BASE: readonly SuffixRule[] = toRules("copula", [
	...NOMINALIZER_UM_TAILS,
	["고", "'is ... and'"],
	["니", "'because [it] is'"],
	["나", "'though [it] is'"],
	["매", "'when/since [it] is'"],
	["되", "'though [it] is'"],
	["면", "'if [it] is'"],
	["다", "'was'"],
	["는", "modifier"],
	["는데", "'while / and'"],
	["는지", "'whether'"],
	["는지라", "'because / since'"],
	["는고", "archaic question"],
	["는고로", "'because' (archaic KRV)"],
	["더니", "'and then'"],
	["던", "retrospective modifier"],
	["더면", "counterfactual"],
	["던들", "counterfactual"],
	["도다", "exclamatory"],
	["구나", "exclamatory"],
	["느니라", "declarative"],
	["느냐", "question"],
	["느뇨", "archaic question"],
	["느니", "'since'"],
	["노라", "1st-person declarative"],
	["노니", "1st-person 'for I ...'"],
	["나니", "'for / since'"],
	["나이다", "polite declarative"],
	["나이까", "polite question"],
	["거든", "conditional"],
	["거니와", "'indeed, yet'"],
	["거늘", "'when / since'"],
	["다가", "'and then'"],
	["다고", "quotative"],
	["으니", "'so / since'"],
	["으나", "'but / though'"],
	["으며", "'and'"],
	["으면", "'if'"],
	["으매", "'when / since'"],
	["으되", "'though'"],
	["으므로", "'because'"],
	["으리라", "presumption"],
	["으리니", "presumption connective"],
	["으리요", "rhetorical"],
	["으리로다", "exclamatory presumption"],
	["으리이다", "polite presumption"],
	["으리이까", "polite rhetorical question"],
	["은즉", "'since / when'"],
	["은들", "concessive"],
	["을", "modifier"],
	["을지라도", "'even though'"],
	["을찌라도", "'even though' (archaic KRV)"],
]);

const COPULA_I_FUSED_SET = new Set([
	...COPULA_I_FUSED_SPECS.map(([s]) => s),
	...COPULA_NOMINALIZER_SPECS.map(([s]) => s),
]);
const COPULA_PREFINAL_ONLY_SET = new Set(COPULA_PREFINAL_ONLY_BASE.map((r) => r.suffix));
const ALL_COPULA_BASE: readonly SuffixRule[] = [
	...COPULA_BASE_ENDINGS,
	...COPULA_PREFINAL_ONLY_BASE,
];

const EPENTHETIC_EU_ENDINGS: readonly RuleSpec[] = [
	["소서", "polite request ('please')"],
	["니이다", "polite declarative ('indeed')"],
	["니이까", "polite question ('do ...?')"],
	["나이다", "polite archaic declarative"],
	["나이까", "polite archaic question"],
	["리로다", "future exclamatory ('will surely')"],
	["리이다", "polite future declarative ('shall / will')"],
	["리이까", "polite future question ('shall ...?')"],
	["리라", "future declarative ('shall / will')"],
	["리니", "future connective ('for ... will')"],
	["리요", "rhetorical future ('would ...?')"],
	["리야", "rhetorical future ('would ...?')"],
	["랴", "rhetorical question ('would ...?')"],
	["려나이까", "polite intent question"],
	["려나이다", "polite intent declarative"],
	["려느냐", "question ('do ... intend to?')"],
	["려는가", "intent question ('intending to?')"],
	["려니와", "'indeed, yet'"],
	["려거든", "'if intending to'"],
	["려다가", "'while intending to'"],
	["려고", "'in order to'"],
	["려면", "'if intending to'"],
	["려는", "'intending to' (modifier)"],
	["려니", "'for ... intends to'"],
	["려", "'intending to / in order to'"],
	["러", "'in order to'"],
	["면서", "'while doing'"],
	["므로", "'because / since'"],
	["니라", "-니라 (declarative)"],
	["매", "archaic connective ('when / since')"],
	["며", "'and / while'"],
	["니", "'so / since / when'"],
	["나", "'but / though'"],
	["냐", "question ('do ...?')"],
	["뇨", "archaic question ('do ...?')"],
	["면", "'if / when'"],
	["라", "imperative / declarative"],
	["사", "archaic connective ('having ...')"],
	["되", "'though / saying'"],
];

const EPENTHETIC_EU_SET = new Set(EPENTHETIC_EU_ENDINGS.map(([s]) => s));

const CONNECTIVE_PAIRS: readonly RuleSpec[] = [
	["다가", "'and then'"],
	["서는", "'after doing' + topic"],
	["야", "'must / only if'"],
	["도", "'even if / though'"],
	["서", "'because / and then'"],
];

const KRV_SOLEMN_SPECS: readonly (readonly [tail: string, note: string])[] = [
	["라도", "'even though'"],
	["니라", "solemn command / 'shall'"],
	["니", "solemn connective ('shall ... for')"],
	["며", "solemn 'shall ... and'"],
	["어다", "blessing / imperative ('let there be')"],
	["로다", "solemn praise / blessing"],
];

const MODIFIER_GEOT_SPECS: readonly (readonly [tail: string, note: string])[] = [
	["이니이다", "'shall / will' (polite KRV)"],
	["이니라", "'shall / will' (declarative)"],
	["이며", "'shall ... and'"],
	["이요", "'shall ... and'"],
	["이니", "'for ... shall'"],
	["이라", "'shall / will'"],
];

const BASE_VERB_ENDINGS: readonly SuffixRule[] = toRules("verb", [
	...EPENTHETIC_EU_ENDINGS,
	...NOMINALIZER_UM_TAILS,
	["시겠느니라", "-시- (hon.) + future declarative"],
	["시도소이다", "-시- (hon.) + polite exclamatory"],
	["시는도다", "-시- (hon.) + exclamatory"],
	["시는고로", "-시- (hon.) + 'because' (archaic KRV)"],
	["시는지라", "-시- (hon.) + 'because / since'"],
	["시는고", "-시- (hon.) + archaic question"],
	["시는가", "-시- (hon.) + question"],
	["시는", "-시- (hon.) + present modifier"],
	["신지라", "-시- (hon.) + 'because / since'"],
	["신줄을", "-시- (hon.) + 'that [one] did'"],
	["신대로", "-시- (hon.) + 'according to'"],
	["신바", "-시- (hon.) + 'that which'"],
	["신지", "-시- (hon.) + 'whether / since'"],
	["신즉", "-시- (hon.) + 'since / when'"],
	["신들", "-시- (hon.) + concessive ('even if')"],
	["신대", "-시- (hon.) + 'when / as'"],
	["신", "-시- (hon.) + past modifier"],
	...NOMINALIZER_CASE_TAILS.map(([tail, note]): RuleSpec => [`심${tail}`, `-시- (hon.) + ${note}`]),
	["심으로", "-시- (hon.) + 'by doing'"],
	["심", "-시- (hon.) + nominalizer"],
	["실찌니라", "-시- (hon.) + 'shall' (archaic KRV)"],
	["실지니라", "-시- (hon.) + 'shall'"],
	["실찌어다", "-시- (hon.) + blessing / imperative (KRV)"],
	["실지어다", "-시- (hon.) + blessing / imperative"],
	["실찌라도", "-시- (hon.) + 'even though' (KRV)"],
	["실지라도", "-시- (hon.) + 'even though'"],
	["실찌며", "-시- (hon.) + 'shall ... and' (KRV)"],
	["실지며", "-시- (hon.) + 'shall ... and'"],
	["실찌니", "-시- (hon.) + 'shall ... for' (KRV)"],
	["실지니", "-시- (hon.) + 'shall ... for'"],
	["실찐대", "-시- (hon.) + 'if / since' (KRV)"],
	["실진대", "-시- (hon.) + 'if / since'"],
	["실줄을", "-시- (hon.) + 'that [one] will'"],
	["실지라", "-시- (hon.) + 'shall'"],
	["실찌라", "-시- (hon.) + 'shall' (KRV)"],
	["실", "-시- (hon.) + future modifier"],
	["시기에", "-시- (hon.) + 'when / to do'"],
	["시기를", "-시- (hon.) + 'to do'"],
	["시기로", "-시- (hon.) + 'to do'"],
	["시게", "-시- (hon.) + 'so that'"],
	["시지", "-시- (hon.) + negative/connective"],
	["시는데", "-시- (hon.) + 'while / when'"],
	["시던", "-시- (hon.) + past modifier"],
	["시더라", "-시- (hon.) + past observed"],
	["시더니", "-시- (hon.) + 'and then'"],
	["시거니와", "-시- (hon.) + 'indeed, yet'"],
	["시거늘", "-시- (hon.) + 'when / since'"],
	["시거든", "-시- (hon.) + 'if / when'"],
	["시거나", "-시- (hon.) + 'whether ... or'"],
	["시도다", "-시- (hon.) + exclamatory"],
	["시고", "-시- (hon.) + 'and'"],
	["도소이다", "polite archaic exclamatory"],
	["이니이다", "polite KRV declarative"],
	["한고로", "'because' (archaic KRV)", "하"],
	["한지라", "'because / since'", "하"],
	["한즉", "'since / when'", "하"],
	["한대", "'when / as'", "하"],
	["한대로", "'according to'", "하"],
	["한바", "'that which'", "하", undefined, true],
	["한것", "'the thing that'", "하", undefined, true],
	["할것", "'that which will'", "하", undefined, true],
	["하냐", "question ('do ...?')", "하"],
	["하므로", "'because / since'", "하"],
	["한다", "present declarative", "하"],
	["된바", "'that which is'", "되", undefined, true],
	...KRV_SOLEMN_SPECS.flatMap(([tail, note]): RuleSpec[] => [
		[`을찌${tail}`, `${note} (archaic KRV)`],
		[`을지${tail}`, note],
		[`찌${tail}`, `${note} (archaic KRV)`],
		[`지${tail}`, note],
	]),
	...MODIFIER_GEOT_SPECS.flatMap(([tail, note]): RuleSpec[] => [
		[`을것${tail}`, note],
		[`것${tail}`, note],
	]),
	["을찌라", "solemn declarative ('shall') (archaic KRV)"],
	["찌라", "solemn declarative ('shall') (archaic KRV)"],
	["을지라", "solemn declarative ('shall')"],
	["지라", "'because / since'"],
	["을찐대", "'if indeed / since' (archaic KRV)"],
	["을진대", "'if indeed / since'"],
	["찐대", "'if indeed / since' (archaic KRV)"],
	["을찐저", "archaic prophetic ('surely')"],
	["찐저", "archaic prophetic ('surely')"],
	["을쌔", "archaic connective ('when / as')"],
	["쌔", "archaic connective ('when / as')"],
	["을만한", "'worth / able to'"],
	["만한", "'worth / able to'"],
	["을는지", "'whether ... might'"],
	["을줄을", "'that / how [one] will'"],
	["은줄을", "'that [one] did'"],
	["는줄을", "'that [one] does'"],
	["줄을", "'that / how' (object)"],
	["는고로", "'because' (archaic KRV)"],
	["은고로", "'because' (archaic KRV)"],
	["는지라", "'because / since'"],
	["은지라", "'because / since'"],
	["은즉", "'since / when'"],
	["은들", "concessive ('even if')"],
	["는즉", "'since / when'"],
	["은대", "'when / as'"],
	["은데", "'while / when / and'"],
	["은지", "'whether / since'"],
	["는지", "'whether'"],
	["는가", "question ('does ...?')"],
	["은가", "question ('is / did ...?')"],
	["는고", "archaic question"],
	["은고", "archaic question"],
	["느니라", "timeless declarative"],
	["는도다", "poetic exclamatory"],
	["노라", "1st-person declarative"],
	["노니", "1st-person 'for I ...'"],
	["느냐", "question ('do you ...?')"],
	["느뇨", "archaic question ('do ...?')"],
	["느니", "'since'"],
	["거니와", "'indeed, yet / besides'"],
	["거나", "'whether ... or'"],
	["거든", "'if / when'"],
	["거늘", "archaic connective ('when / since')"],
	["건대", "'when considering'"],
	["는다", "present declarative"],
	["더이다", "polite past observed"],
	["더면", "counterfactual ('if ... had')"],
	["던들", "counterfactual ('if ... had')"],
	["더라", "observed past"],
	["더니", "'and then / since'"],
	["던", "retrospective past modifier"],
	["도다", "exclamatory"],
	["나니", "'for / since'"],
	["는데", "'while / when / and'"],
	["는대로", "'as / according to'"],
	["은대로", "'as / according to'"],
	["는바", "'that which'"],
	["은바", "'that which'"],
	["는것", "'the thing that'"],
	["은것", "'the thing that'"],
	["을것", "'that which will'"],
	["기가", "nominalized subject"],
	["기에", "'for / at doing'"],
	["기를", "nominalized object"],
	["기로", "'by / to do'"],
	["기는", "nominalized topic"],
	["기도", "nominalized + 'also'"],
	["기만", "nominalized + 'only'"],
	["기까지", "nominalized + 'until'"],
	["지도", "'nor / even'"],
	["지는", "negative/connective + topic"],
	["고자", "'wishing to / intending to'"],
	["고도", "'even after / although'"],
	["고는", "'after doing'"],
	["도록", "'so that / until'"],
	["든지", "'whether ... or'"],
	["다고", "quotative ('that ...')"],
	["는구나", "exclamatory ('how ...!')"],
	["구나", "exclamatory ('how ...!')"],
	["을꼬", "archaic question ('what shall ...?')"],
	["꼬", "archaic question ('what shall ...?')"],
	["고", "'and / then'"],
	["도", "'even / though'"],
	...["어", "아", "여"].flatMap((vowel) =>
		CONNECTIVE_PAIRS.map(([tail, note]): RuleSpec => [`${vowel}${tail}`, note]),
	),
	["다가", "'while doing, then'"],
	["라고", "quotative ('to / saying')"],
	["너라", "imperative (after 오다)"],
	["아라", "imperative"],
	["어라", "imperative"],
	["지", "negative / auxiliary connective"],
	["치", "contracted -하지 ('not / do')", "하"],
	["케", "contracted -하게 (causative)", "하"],
	["게", "causative / 'so that'"],
	["기", "nominalizer ('-ing')"],
	["자", "hortative ('let us ...')"],
	["을까", "'lest / might'"],
	["까", "'lest / might'"],
	["즉", "'when / since' (after -ㄴ)"],
	["들", "concessive ('even if') (after -ㄴ)"],
	["바", "'that which' (after -ㄴ)"],
	["대", "'when / as' (after -ㄴ)"],
	["는", "present modifier"],
	["은", "past/adj modifier"],
	["을", "future modifier"],
	["다", "declarative"],
	["서", "'and then / so'"],
	["여", "connective"],
	["아", "connective"],
	["어", "connective"],
	["으니", "'so / since / when'"],
	["으나", "'but / though'"],
	["으며", "'and / while'"],
	["으면", "'if / when'"],
	["으매", "'when / since'"],
	["으되", "'though / saying'"],
	["으므로", "'because / since'"],
]);

const HUMBLE_O_COMPAT = new Set([
	"니",
	"나",
	"며",
	"매",
	"되",
	"니이다",
	"니이까",
	"리이다",
	"리이까",
	"리라",
	"리니",
	"리요",
]);

const HUMBLE_OPT_COMPAT = new Set([
	"나이다",
	"나이까",
	"나니",
	"소서",
	"시며",
	"시고",
	"시되",
	"시니",
	"시매",
	"시니라",
	"시리라",
	"시니이다",
	"시니이까",
	"시나이다",
	"시나이까",
	"시오",
	"시",
]);

const FUTURE_COMPAT = new Set([
	"다",
	"고",
	"다고",
	"느니라",
	"느냐",
	"느뇨",
	"나이다",
	"나이까",
	"노라",
	"노니",
	"도다",
	"는지라",
	"는데",
	"는지",
	"는고",
	"거니와",
	"거늘",
	"거든",
	"으니",
	"으나",
	"으며",
	"으면",
	"으므로",
	"사오",
	"사오니",
	"사오나",
	"사오며",
	"사오매",
	"사오되",
	"사",
	"오니",
	"오나",
	"오며",
	"오매",
	"오되",
	"오",
	"옵",
	"삽",
	"압",
]);

const PAST_COMPAT = new Set([
	"다",
	"고",
	"다고",
	"다가",
	"던",
	"더라",
	"더니",
	"더면",
	"던들",
	"도다",
	"구나",
	"느니라",
	"느냐",
	"느뇨",
	"느니",
	"노라",
	"노니",
	"나니",
	"나이다",
	"나이까",
	"니이다",
	"니이까",
	"니라",
	"는",
	"는지",
	"는데",
	"는지라",
	"는고",
	"는고로",
	"거니와",
	"거늘",
	"거든",
	"은",
	"은즉",
	"은들",
	"을",
	"을지라도",
	"을찌라도",
	"으니",
	"으나",
	"으며",
	"으면",
	"으매",
	"으되",
	"으므로",
	"으리이다",
	"으리이까",
	"으리로다",
	"으리라",
	"으리니",
	"으리요",
	"음",
	"음이",
	"음은",
	"음을",
	"음이라",
	"임",
	"임이라",
	"음이요",
	"음이며",
	"음이니라",
	"음이니이다",
	"음이로구나",
	"음이러라",
	"음이더라",
	"음이로다",
	"음이어늘",
	"음인지라",
	"음인즉",
	"음이여",
	"음으로",
	"사",
	"사오",
	"삽",
	"압",
	"옵",
	"오",
	"겠",
	"었",
]);

const byLongestSuffix = (a: SuffixRule, b: SuffixRule) => b.suffix.length - a.suffix.length;
const SORTED_PARTICLE_RULES: readonly SuffixRule[] = [...PARTICLE_RULES].sort(byLongestSuffix);
const SORTED_COPULA_BASE: readonly SuffixRule[] = [...ALL_COPULA_BASE].sort(byLongestSuffix);
const SORTED_VERB_BASE: readonly SuffixRule[] = [...BASE_VERB_ENDINGS].sort(byLongestSuffix);

const RIEUL_MODIFIER_ENDINGS = new Set([
	...KRV_SOLEMN_SPECS.flatMap(([tail]) => [`찌${tail}`, `지${tail}`]),
	...MODIFIER_GEOT_SPECS.map(([tail]) => `것${tail}`),
	"찐대",
	"찐저",
	"찌라",
	"지라",
	"쌔",
	"만한",
	"줄을",
	"까",
	"꼬",
]);

const NIEUN_MODIFIER_ENDINGS = new Set([
	"지라",
	"즉",
	"들",
	"바",
	"대",
	"지",
	"줄을",
	"고로",
	"가",
]);

/** Endings that only attach after a -ㄹ/-ㄴ modifier coda, never directly to a bare verb stem. */
const MODIFIER_ONLY_ENDINGS = new Set([
	...MODIFIER_GEOT_SPECS.map(([tail]) => `것${tail}`),
	"까",
	"즉",
	"들",
	"바",
	"대",
	"쌔",
	"만한",
	"줄을",
	"고로",
]);

const CODA_MODIFIER_NOTES: Readonly<Record<string, string>> = {
	ㄴ: "-ㄴ (modifier)",
	ㄹ: "-ㄹ (future modifier)",
	ㅁ: "-ㅁ (nominalizer)",
};

/** Pre-noun determiners that never take case particles or copulas. */
const DETERMINER_ONLY = new Set([
	"한",
	"두",
	"세",
	"온",
	"각",
	"첫",
	"내",
	"네",
	"옛",
	"뭇",
	"모든",
	"어느",
	"어떤",
	"무슨",
]);

/** Bare 1-char forms that are primarily verb modifiers (while inflected forms like 선을/벨을 are nouns). */
const BARE_VERB_MODIFIER_PREFER = new Set(["선", "벨"]);

/** 1-char noun + particle forms that resolve to predicates in KRV (keeps 나와 = "with me"). */
const ONE_CHAR_VERB_PREFER = new Set([
	"입은",
	"숨은",
	"낮은",
	"남은",
	"벗은",
	"검은",
	"굽은",
	"품은",
	"가는",
	"사는",
	"오는",
	"대는",
	"매는",
	"비는",
	"도와",
	"남이니라",
	"남이여",
]);

/** Suffixes on 1-char nouns where predicate parsing takes precedence. */
const AMBIGUOUS_ONE_CHAR_NOMINAL_SUFFIXES = new Set(["아", "가", "들", "이고", "이며", "이니"]);

/** High-frequency surface overrides over rarer homographs (ㄹ-deletion, bare 1-2 char predicates). */
const PREFERRED_VERB_SURFACE: Readonly<Record<string, readonly [lemma: string, note: string]>> = {
	아니요: ["아니다", "-요 ('is not ... and')"],
	한다: ["하다", "-ㄴ다 (present declarative)"],
	서: ["서다", "-아/-어 (connective)"],
	긴: ["길다", "-ㄴ (modifier)"],
	비는: ["빌다", "-는 (present modifier)"],
	사는: ["살다", "-는 (present modifier)"],
	사니: ["살다", "-니 ('so / since / when')"],
	사나: ["살다", "-나 ('but / though')"],
	사느니라: ["살다", "-느니라 (timeless declarative)"],
	사나니: ["살다", "-나니 ('for / since')"],
	사시는: ["살다", "-시는 (-시- (hon.) + present modifier)"],
	사시니: ["살다", "-시니 (-시- (hon.) + 'so / as')"],
	사시며: ["살다", "-시며 (-시- (hon.) + 'and / while')"],
	사시고: ["살다", "-시고 (-시- (hon.) + 'and')"],
	파느냐: ["팔다", "-느냐 (question ('do you ...?'))"],
	판지라: ["팔다", "-ㄴ지라 ('because / since')"],
	길러: ["기르다", "-어 (connective)"],
	사심과: ["살다", "-심 (-시- hon. nominalizer) + 과 ('and / with')"],
	남이니라: ["나다", "-ㅁ (nominalizer) + 이니라 ('is' (declarative))"],
	남이여: ["나다", "-ㅁ (nominalizer) + 이여 (archaic vocative ('O ...'))"],
};

/** 1-char nouns whose bare copula forms must not yield to homograph verbs. */
const BARE_COPULA_NOUN_PREFER = new Set(["자", "때", "죄", "씨"]);
const BARE_COPULA_SURFACE_PREFER = new Set(["주시라"]);

interface ExpandedVerbRule {
	suffix: string;
	note: string;
	stem: string;
	baseSuffix: string;
	stemPatch?: string;
}

interface ExpandedCopulaMatch {
	suffix: string;
	note: string;
	stem: string;
	isBareVowelCopula: boolean;
}

type EntryLookup = (key: string) => LexiconEntry | undefined;

interface TokenParts {
	leadPunct: string;
	word: string;
	trailPunct: string;
}

function isSafeLexiconNounStem(stem: string): boolean {
	return stem.length >= 2 && !stem.endsWith("하");
}

function isPredicateHit(entry: LexiconEntry): boolean {
	// Entries omitting pos (e.g. 마르다, 실로) serve as both predicates and nominals.
	return !entry.pos || entry.pos === "verb" || entry.pos === "adj";
}

function isNominalHit(
	entry: LexiconEntry,
	stem: string,
	kind: "particle" | "copula" = "particle",
): boolean {
	if (DETERMINER_ONLY.has(stem)) return false;
	if (entry.pos === "verb" || entry.pos === "adj" || entry.pos === "adv") return false;
	// Allow copula attachment on interjections (e.g. Matt 5:22 라가라 = 라가 + 라).
	if (entry.pos === "interj") return kind === "copula";
	return true;
}

function matchesCodaReq(stem: string, req?: CodaReq): boolean {
	if (!req) return true;
	const coda = stripLastFinalConsonant(stem);
	if (req === "consonant") return coda !== null;
	if (req === "vowel") return coda === null;
	return coda === null || coda.final === "ㄹ";
}

function startsWithVowelEnding(suffix: string): boolean {
	return getFirstInitialConsonant(suffix) === "ㅇ";
}

function allowsRieulDeletion(suffix: string): boolean {
	const lead = getFirstInitialConsonant(suffix);
	return lead === "ㄴ" || lead === "ㅅ" || lead === "ㅂ" || startsWithOpenOVowel(suffix);
}

function isEuInitialEnding(suffix: string): boolean {
	if (!suffix) return false;
	const first = suffix[0];
	return first === "으" || first === "은" || first === "을" || first === "음";
}

function makeToken(
	parts: TokenParts,
	raw: string,
	lemma: string,
	entry: LexiconEntry,
	grammarNote?: string,
): GlossToken {
	return {
		raw,
		...parts,
		lemma,
		gloss: entry.gloss,
		hanja: entry.hanja,
		pos: entry.pos,
		grammarNote,
		matched: true,
	};
}

function getBIrregularLemma(stem: string): string | null {
	if (stem.length < 2) return null;
	const last = stem[stem.length - 1];
	// Modern 우/워/웠 plus 1961 KRV archaic 와/왔
	if (last !== "우" && last !== "워" && last !== "와" && last !== "웠" && last !== "왔") {
		return null;
	}
	const prefix = stem.slice(0, -1);
	if (hasFinalConsonant(prefix)) return null;
	if (
		(last === "와" || last === "왔") &&
		prefix.length === 1 &&
		prefix !== "도" &&
		prefix !== "고"
	) {
		return null;
	}
	const patched = replaceLastFinalConsonant(prefix, "ㅂ");
	return patched ? `${patched}다` : null;
}

function pushUnique(target: string[], val: string | null | undefined): void {
	if (val && !target.includes(val)) target.push(val);
}

function withRieulLemma(stem: string): string | null {
	const withRieul = replaceLastFinalConsonant(stem, "ㄹ");
	return withRieul ? `${withRieul}다` : null;
}

function pushStemContractions(target: string[], stem: string): void {
	if (stem.endsWith("하여")) pushUnique(target, `${stem.slice(0, -2)}하다`);
	const uncontracted = uncontractVowelStem(stem);
	if (uncontracted) pushUnique(target, `${uncontracted}다`);
}

function generateRegularPredicateCandidates(
	rawStem: string,
	suffix: string,
	allowHaSuffix = false,
): string[] {
	if (!rawStem) return [];
	const candidates: string[] = [];

	const lastCoda = stripLastFinalConsonant(rawStem);
	const blockedBeforeEu =
		isEuInitialEnding(suffix) && (lastCoda === null || lastCoda.final === "ㄹ");
	if (!blockedBeforeEu) pushUnique(candidates, `${rawStem}다`);

	pushStemContractions(candidates, rawStem);

	if (lastCoda?.final === "ㅆ") {
		pushUnique(candidates, `${lastCoda.stem}다`);
		const euRestored = restoreEuIrregularStem(rawStem);
		if (euRestored) pushUnique(candidates, `${euRestored}다`);
	}

	if (allowHaSuffix && !rawStem.endsWith("하")) pushUnique(candidates, `${rawStem}하다`);
	return candidates;
}

function generateIrregularPredicateCandidates(rawStem: string, suffix: string): string[] {
	if (!rawStem) return [];
	const candidates: string[] = [];

	const vowelEnding = startsWithVowelEnding(suffix);
	const lastCoda = stripLastFinalConsonant(rawStem);

	pushUnique(candidates, getBIrregularLemma(rawStem));

	// 르-irregular
	const lastChar = rawStem[rawStem.length - 1];
	if (lastChar === "러" || lastChar === "라" || lastChar === "렀" || lastChar === "랐") {
		const prev = stripLastFinalConsonant(rawStem.slice(0, -1));
		if (prev && prev.final === "ㄹ") pushUnique(candidates, `${prev.stem}르다`);
	}

	// 러-irregular
	if (
		rawStem.length >= 3 &&
		(lastChar === "러" || lastChar === "렀") &&
		rawStem[rawStem.length - 2] === "르"
	) {
		pushUnique(candidates, `${rawStem.slice(0, -1)}다`);
	}

	// ㅡ-irregular
	if (
		vowelEnding ||
		lastCoda?.final === "ㅆ" ||
		suffix === "" ||
		suffix.startsWith("서") ||
		suffix.startsWith("도") ||
		suffix.startsWith("야") ||
		suffix.startsWith("다가")
	) {
		const euRestored = restoreEuIrregularStem(rawStem);
		if (euRestored) pushUnique(candidates, `${euRestored}다`);
		if (!hasFinalConsonant(rawStem) && vowelEnding) {
			pushUnique(candidates, `${rawStem}으다`);
		}
	}

	// ㄷ-irregular (before vowel-initial endings only)
	if (vowelEnding && lastCoda?.final === "ㄹ") {
		const withDigeut = replaceLastFinalConsonant(rawStem, "ㄷ");
		if (withDigeut) pushUnique(candidates, `${withDigeut}다`);
	}

	// ㅅ-irregular (before vowel-initial endings only)
	if (vowelEnding && !hasFinalConsonant(rawStem)) {
		const withSiot = replaceLastFinalConsonant(rawStem, "ㅅ");
		if (withSiot) pushUnique(candidates, `${withSiot}다`);
	}

	// ㄹ-deletion (before ㄴ/ㅅ/ㅂ/오 endings only)
	if (allowsRieulDeletion(suffix) && !hasFinalConsonant(rawStem)) {
		pushUnique(candidates, withRieulLemma(rawStem));
	}

	return candidates;
}

function matchFirstPredicate(
	raw: string,
	parts: TokenParts,
	candidates: readonly (string | null | undefined)[],
	lookup: EntryLookup,
	grammarNote: string,
): GlossToken | null {
	for (const candidate of candidates) {
		if (!candidate) continue;
		const hit = lookup(candidate);
		if (hit && isPredicateHit(hit)) return makeToken(parts, raw, candidate, hit, grammarNote);
	}
	return null;
}

function findPredicateToken(
	raw: string,
	parts: TokenParts,
	stem: string,
	suffix: string,
	lookup: EntryLookup,
	grammarNote: string,
	mode: "regular" | "irregular" | "both",
	allowHaSuffix = false,
): GlossToken | null {
	if (mode !== "irregular") {
		const hit = matchFirstPredicate(
			raw,
			parts,
			generateRegularPredicateCandidates(stem, suffix, allowHaSuffix),
			lookup,
			grammarNote,
		);
		if (hit) return hit;
	}
	if (mode !== "regular") {
		return matchFirstPredicate(
			raw,
			parts,
			generateIrregularPredicateCandidates(stem, suffix),
			lookup,
			grammarNote,
		);
	}
	return null;
}

/** Right-to-left compositional peeling of optional KRV prefinal morphemes (-으-/-시-/-었-/-겠-/-사옵-/-오-). */
function peelVerbPrefinals(
	prefix: string,
	baseSuffix: string,
	baseNote: string,
	out: ExpandedVerbRule[],
	allowExact = false,
): void {
	const emit = (stem: string, peeledSuffix: string, notes: string[], stemPatch?: string) => {
		const fullStem = stemPatch ? `${stem}${stemPatch}` : stem;
		if (!fullStem && !allowExact) return;
		const fullSuffix = `${peeledSuffix}${baseSuffix}`;
		const note = notes.length > 0 ? `${notes.join(" + ")} + ${baseNote}` : baseNote;
		out.push({ suffix: fullSuffix, note, stem: fullStem, baseSuffix, stemPatch });
	};

	const walk = (
		cur: string,
		peeled: string,
		notes: string[],
		headToken: string,
		used: { humble: boolean; future: boolean; past: number; hon: boolean },
	) => {
		emit(cur, peeled, notes);

		// Optional epenthetic -으- on eligible bare endings or honorific -시-/-셨-
		if (cur.endsWith("으") && cur.length > 1) {
			const nextHead = headToken || baseSuffix;
			if (
				(peeled === "" && EPENTHETIC_EU_SET.has(baseSuffix)) ||
				nextHead.startsWith("시") ||
				nextHead.startsWith("셨") ||
				nextHead.startsWith("실") ||
				nextHead.startsWith("신") ||
				nextHead.startsWith("심")
			) {
				walk(cur.slice(0, -1), `으${peeled}`, notes, `으${nextHead}`, used);
			}
		}

		// Humble slot: -사오-/-오-, -사옵-/-옵-/-삽-/-압-
		if (!used.humble) {
			if (HUMBLE_O_COMPAT.has(headToken) && cur.endsWith("오") && cur.length > 1) {
				const next = cur.slice(0, -1);
				const nextUsed = { ...used, humble: true };
				if (next.endsWith("사") && next.length > 1) {
					walk(next.slice(0, -1), `사오${peeled}`, ["humble", ...notes], "사오", nextUsed);
				}
				walk(next, `오${peeled}`, ["humble", ...notes], "오", nextUsed);
			}
			if (HUMBLE_OPT_COMPAT.has(headToken)) {
				for (const [m, label] of [
					["사옵", "humble"],
					["사삽", "humble"],
					["옵", "humble"],
					["삽", "humble"],
					["압", "humble"],
				] as const) {
					if (cur.endsWith(m) && cur.length > m.length) {
						walk(cur.slice(0, -m.length), `${m}${peeled}`, [label, ...notes], m, {
							...used,
							humble: true,
						});
					}
				}
			}
		}

		// Future/conjectural slot: -겠-
		if (!used.future && FUTURE_COMPAT.has(headToken) && cur.endsWith("겠") && cur.length > 1) {
			walk(cur.slice(0, -1), `겠${peeled}`, ["future", ...notes], "겠", {
				...used,
				future: true,
			});
		}

		// Past / double-past slot: -었-/-았-/-였-/-했- and fused honorific past -셨-
		if (used.past < 2 && PAST_COMPAT.has(headToken)) {
			const pastLabel = used.past === 0 ? "past" : "double-past";
			for (const m of ["었", "았", "였"] as const) {
				if (cur.endsWith(m) && cur.length > 1) {
					walk(cur.slice(0, -1), `${m}${peeled}`, [pastLabel, ...notes], m, {
						...used,
						past: used.past + 1,
					});
				}
			}
			if (cur.endsWith("했") && cur.length > 1) {
				emit(cur.slice(0, -1), `했${peeled}`, [pastLabel, ...notes], "하");
			}
			if (!used.hon && cur.endsWith("셨") && cur.length > 1) {
				const next = cur.slice(0, -1);
				emit(next, `셨${peeled}`, ["-시- (hon.)", pastLabel, ...notes]);
				if (next.endsWith("으") && next.length > 1) {
					emit(next.slice(0, -1), `으셨${peeled}`, ["-시- (hon.)", pastLabel, ...notes]);
				}
				if (next.endsWith("하") && next.length > 1) {
					emit(next.slice(0, -1), `하셨${peeled}`, ["-시- (hon.)", pastLabel, ...notes], "하");
				}
			}
		}

		// Honorific slot: -(으)시- (never peel directly before -어/-아/-여 so 적시어다가 -> 적시다 stays intact).
		if (
			!used.hon &&
			cur.endsWith("시") &&
			cur.length > 1 &&
			!headToken.startsWith("어") &&
			!headToken.startsWith("아") &&
			!headToken.startsWith("여")
		) {
			const next = cur.slice(0, -1);
			const nextUsed = { ...used, hon: true };
			walk(next, `시${peeled}`, ["-시- (hon.)", ...notes], "시", nextUsed);
			if (next.endsWith("으") && next.length > 1) {
				walk(next.slice(0, -1), `으시${peeled}`, ["-시- (hon.)", ...notes], "시", nextUsed);
			}
		}
	};

	walk(prefix, "", [], baseSuffix, { humble: false, future: false, past: 0, hon: false });

	// Emit humble/honorific 하-contracted stem forms (e.g. 하옵소서, 하사오니)
	const snapshotLen = out.length;
	for (let i = 1; i < snapshotLen; i++) {
		const cand = out[i];
		if (cand.stem.endsWith("하") && cand.stem.length === 1 && cand.suffix.includes("옵")) {
			out.push({ ...cand });
		}
	}
}

function expandCopulaMatches(word: string): ExpandedCopulaMatch[] {
	const results: ExpandedCopulaMatch[] = [];
	const push = (stem: string, suffix: string, note: string, isBareVowelCopula: boolean) => {
		if (!stem || !matchesCodaReq(stem, isBareVowelCopula ? "vowel" : undefined)) return;
		results.push({ suffix, note, stem, isBareVowelCopula });
	};

	for (const rule of SORTED_COPULA_BASE) {
		if (!word.endsWith(rule.suffix) || word.length <= rule.suffix.length) continue;
		const prefix = word.slice(0, -rule.suffix.length);

		// Fused 이-/임-/시- copula forms attach directly (consonant or vowel stems)
		if (COPULA_I_FUSED_SET.has(rule.suffix)) {
			push(prefix, rule.suffix, rule.note, false);
			continue;
		}
		if (!COPULA_PREFINAL_ONLY_SET.has(rule.suffix)) {
			if (prefix.endsWith("이") && prefix.length > 1) {
				push(prefix.slice(0, -1), `이${rule.suffix}`, rule.note, false);
			}
			push(prefix, rule.suffix, rule.note, true);
		}

		// Compositional copula prefinals: 이(∅) + [었/였]+ [겠]? + [오]? + base
		const peelCopula = (
			cur: string,
			peeled: string,
			notes: string[],
			headToken: string,
			used: { humble: boolean; future: boolean; past: number; hon: boolean },
		) => {
			if (peeled) {
				const note = `${notes.join(" + ")} + ${rule.note}`;
				if (cur.endsWith("이") && cur.length > 1 && !peeled.startsWith("였")) {
					push(cur.slice(0, -1), `이${peeled}${rule.suffix}`, note, false);
				}
				if (peeled.startsWith("였") || peeled.startsWith("셨") || peeled.startsWith("오")) {
					push(cur, `${peeled}${rule.suffix}`, note, true);
				}
				if (peeled.startsWith("이었") || peeled.startsWith("이셨")) {
					push(cur, `${peeled}${rule.suffix}`, note, false);
				}
			}
			if (!used.humble && HUMBLE_O_COMPAT.has(headToken) && cur.endsWith("오") && cur.length > 1) {
				peelCopula(cur.slice(0, -1), `오${peeled}`, ["humble", ...notes], "오", {
					...used,
					humble: true,
				});
			}
			if (!used.future && FUTURE_COMPAT.has(headToken) && cur.endsWith("겠") && cur.length > 1) {
				peelCopula(cur.slice(0, -1), `겠${peeled}`, ["future", ...notes], "겠", {
					...used,
					future: true,
				});
			}
			if (used.past < 2 && PAST_COMPAT.has(headToken)) {
				const label = used.past === 0 ? "past" : "double-past";
				if (cur.endsWith("이었") && cur.length > 2) {
					peelCopula(cur.slice(0, -2), `이었${peeled}`, [label, ...notes], "었", {
						...used,
						past: used.past + 1,
					});
				} else if (cur.endsWith("였") && cur.length > 1) {
					peelCopula(cur.slice(0, -1), `였${peeled}`, [label, ...notes], "었", {
						...used,
						past: used.past + 1,
					});
				} else if (cur.endsWith("었") && cur.length > 1) {
					peelCopula(cur.slice(0, -1), `었${peeled}`, [label, ...notes], "었", {
						...used,
						past: used.past + 1,
					});
				}
			}
		};

		peelCopula(prefix, "", [], rule.suffix, {
			humble: false,
			future: false,
			past: 0,
			hon: false,
		});
	}

	results.sort((a, b) => b.suffix.length - a.suffix.length);
	return results;
}

function expandVerbRules(word: string): ExpandedVerbRule[] {
	const out: ExpandedVerbRule[] = [];
	const seen = new Set<string>();
	for (const rule of SORTED_VERB_BASE) {
		if (!word.endsWith(rule.suffix)) continue;
		if (rule.allowExact ? word.length < rule.suffix.length : word.length <= rule.suffix.length) {
			continue;
		}
		const prefix = word.slice(0, -rule.suffix.length);
		if (rule.stemPatch) {
			const patchedStem = `${prefix}${rule.stemPatch}`;
			const key = `${rule.suffix}\0${patchedStem}`;
			if (!seen.has(key)) {
				seen.add(key);
				out.push({
					suffix: rule.suffix,
					note: rule.note,
					stem: patchedStem,
					baseSuffix: rule.suffix,
					stemPatch: rule.stemPatch,
				});
			}
			continue;
		}
		const peeled: ExpandedVerbRule[] = [];
		peelVerbPrefinals(prefix, rule.suffix, rule.note, peeled, rule.allowExact);
		for (const item of peeled) {
			const key = `${item.suffix}\0${item.stem}`;
			if (!seen.has(key)) {
				seen.add(key);
				out.push(item);
			}
		}
	}
	out.sort((a, b) => b.suffix.length - a.suffix.length);
	return out;
}

function lookupNominalStem(
	raw: string,
	parts: TokenParts,
	stem: string,
	suffix: string,
	note: string,
	kind: "particle" | "copula",
	lookup: EntryLookup,
	allowSingleCharNoun: boolean,
	getVerbMatch: () => GlossToken | null,
): GlossToken | null {
	const checkDirect = (candidateStem: string, notePrefix = ""): GlossToken | null => {
		if (!allowSingleCharNoun && !isSafeLexiconNounStem(candidateStem)) return null;
		const hit = lookup(candidateStem);
		if (!hit || !isNominalHit(hit, candidateStem, kind)) return null;

		if (
			candidateStem.length === 1 &&
			!notePrefix &&
			(AMBIGUOUS_ONE_CHAR_NOMINAL_SUFFIXES.has(suffix) || ONE_CHAR_VERB_PREFER.has(parts.word))
		) {
			if (getVerbMatch()) return null;
		}
		return makeToken(parts, raw, candidateStem, hit, `${notePrefix}${suffix} (${note})`);
	};

	const direct = checkDirect(stem);
	if (direct) return direct;

	if (stem.endsWith("들") && stem.length >= 2) {
		const pluralHit = checkDirect(stem.slice(0, -1), "들 (plural) + ");
		if (pluralHit) return pluralHit;
	}

	return null;
}

interface NominalCandidate {
	suffix: string;
	note: string;
	stem: string;
	kind: "particle" | "copula";
	isBareVowelCopula: boolean;
}

function collectNominalCandidates(word: string): NominalCandidate[] {
	const candidates: NominalCandidate[] = [];
	for (const rule of SORTED_PARTICLE_RULES) {
		if (!word.endsWith(rule.suffix) || word.length <= rule.suffix.length) continue;
		const stem = word.slice(0, -rule.suffix.length);
		if (!matchesCodaReq(stem, rule.codaReq)) continue;
		candidates.push({
			suffix: rule.suffix,
			note: rule.note,
			stem,
			kind: "particle",
			isBareVowelCopula: false,
		});
	}
	for (const c of expandCopulaMatches(word)) {
		candidates.push({
			suffix: c.suffix,
			note: c.note,
			stem: c.stem,
			kind: "copula",
			isBareVowelCopula: c.isBareVowelCopula,
		});
	}
	candidates.sort((a, b) => b.suffix.length - a.suffix.length);
	return candidates;
}

function matchDirectNominalRules(
	raw: string,
	parts: TokenParts,
	candidates: readonly NominalCandidate[],
	lookup: EntryLookup,
	allowSingleCharNoun: boolean,
	combinedLookup: EntryLookup,
	getCombinedVerbMatch: () => GlossToken | null,
): GlossToken | null {
	const { word } = parts;
	for (const rule of candidates) {
		const { stem, isBareVowelCopula } = rule;

		if (
			isBareVowelCopula &&
			stem.length === 1 &&
			!BARE_COPULA_NOUN_PREFER.has(stem) &&
			!BARE_COPULA_SURFACE_PREFER.has(word) &&
			getCombinedVerbMatch()
		) {
			continue;
		}

		if (isBareVowelCopula && stem.length === 2 && stem.endsWith("리")) {
			const futureBase = combinedLookup(`${stem[0]}다`);
			if (futureBase && isPredicateHit(futureBase)) continue;
		}

		if (rule.suffix === "인" && stem.length === 1 && !hasFinalConsonant(stem)) continue;

		if (
			(rule.kind === "copula" ||
				rule.suffix === "는" ||
				(rule.suffix === "나" && stem.length >= 2) ||
				rule.suffix === "며") &&
			!BARE_COPULA_NOUN_PREFER.has(stem) &&
			!BARE_COPULA_SURFACE_PREFER.has(word) &&
			!(stem === "만나" && rule.suffix === "라") &&
			(!allowSingleCharNoun ||
				isBareVowelCopula ||
				rule.suffix === "나" ||
				rule.suffix === "며" ||
				rule.suffix.startsWith("인") ||
				rule.suffix.startsWith("이겠") ||
				rule.suffix.startsWith("심이"))
		) {
			const directVerb =
				combinedLookup(`${stem}다`) ??
				(rule.suffix.startsWith("이") || rule.suffix.startsWith("인")
					? combinedLookup(`${stem}이다`)
					: undefined);
			if (directVerb && isPredicateHit(directVerb) && getCombinedVerbMatch()) {
				continue;
			}
		}
		if (!allowSingleCharNoun && rule.suffix === "가") {
			const compoundVerb = combinedLookup(`${word}다`);
			if (compoundVerb && isPredicateHit(compoundVerb)) continue;
		}

		const nominalHit = lookupNominalStem(
			raw,
			parts,
			stem,
			rule.suffix,
			rule.note,
			rule.kind,
			lookup,
			allowSingleCharNoun,
			getCombinedVerbMatch,
		);
		if (nominalHit) return nominalHit;
	}
	return null;
}

function matchDerivedNominalRules(
	raw: string,
	parts: TokenParts,
	candidates: readonly NominalCandidate[],
	lookup: EntryLookup,
	allowSingleCharNoun: boolean,
	combinedLookup: EntryLookup,
): GlossToken | null {
	for (const rule of candidates) {
		const { stem } = rule;

		for (const [nomSuffix, nomDesc] of [
			["으심", "-으심 (-시- hon. nominalizer)"],
			["심", "-심 (-시- hon. nominalizer)"],
			["음", "-음 (nominalizer)"],
		] as const) {
			if (stem.endsWith(nomSuffix) && stem.length > nomSuffix.length) {
				const hit = findPredicateToken(
					raw,
					parts,
					stem.slice(0, -nomSuffix.length),
					nomSuffix,
					lookup,
					`${nomDesc} + ${rule.suffix} (${rule.note})`,
					"both",
				);
				if (hit) return hit;
			}
		}

		const coda = stripLastFinalConsonant(stem);
		if (coda?.final === "ㄻ") {
			const directLmPred = combinedLookup(`${stem}다`);
			if (!directLmPred || !isPredicateHit(directLmPred)) {
				const withRieul = replaceLastFinalConsonant(stem, "ㄹ");
				if (withRieul) {
					const hit = findPredicateToken(
						raw,
						parts,
						withRieul,
						"ㅁ",
						lookup,
						`-ㅁ (nominalizer) + ${rule.suffix} (${rule.note})`,
						"regular",
					);
					if (hit) return hit;
				}
			}
		}

		const allowCoda =
			coda &&
			coda.final in CODA_MODIFIER_NOTES &&
			rule.suffix !== "아" &&
			(rule.kind === "particle"
				? coda.stem.length >= 2 || (allowSingleCharNoun && coda.final === "ㅁ")
				: coda.final === "ㅁ" && (coda.stem.length >= 2 || allowSingleCharNoun));
		if (coda && allowCoda) {
			const directStemPred = combinedLookup(`${stem}다`);
			const blocksCodaNominal =
				coda.final === "ㅁ" &&
				directStemPred &&
				isPredicateHit(directStemPred) &&
				(rule.suffix === "은" || rule.suffix === "을");
			if (!blocksCodaNominal) {
				const hit = findPredicateToken(
					raw,
					parts,
					coda.stem,
					coda.final,
					lookup,
					`-${coda.final} + ${rule.suffix} (${rule.note})`,
					"regular",
				);
				if (hit) return hit;
			}
		}
	}
	return null;
}

function matchBareConnectivePredicate(
	raw: string,
	parts: TokenParts,
	lookup: EntryLookup,
): GlossToken | null {
	const { word } = parts;
	const candidates: string[] = [];
	pushStemContractions(candidates, word);
	if (word.length >= 2 && endsWithOpenAEoVowel(word)) {
		pushUnique(candidates, `${word}다`);
	}
	for (const cand of generateIrregularPredicateCandidates(word, "")) {
		pushUnique(candidates, cand);
	}
	return matchFirstPredicate(raw, parts, candidates, lookup, "-아/-어 (connective)");
}

function matchVerbOrModifier(
	raw: string,
	parts: TokenParts,
	verbRules: readonly ExpandedVerbRule[],
	lookup: EntryLookup,
): GlossToken | null {
	const { word } = parts;

	if (Object.hasOwn(PREFERRED_VERB_SURFACE, word)) {
		const [prefLemma, prefNote] = PREFERRED_VERB_SURFACE[word];
		const hit = matchFirstPredicate(raw, parts, [prefLemma], lookup, prefNote);
		if (hit) return hit;
	}

	const bareConnective = matchBareConnectivePredicate(raw, parts, lookup);
	if (bareConnective) return bareConnective;

	if (word.endsWith("다") && word.length >= 2) {
		const pastStem = word.slice(0, -1);
		if (stripLastFinalConsonant(pastStem)?.final === "ㅆ") {
			const hit = findPredicateToken(
				raw,
				parts,
				pastStem,
				"다",
				lookup,
				"-ㅆ다 (past tense)",
				"both",
			);
			if (hit) return hit;
		}
	}

	const strippedTail = stripLastFinalConsonant(word);
	const tailModNote = strippedTail ? CODA_MODIFIER_NOTES[strippedTail.final] : undefined;
	if (strippedTail && tailModNote && !/(?:었|았|였|겠|했|던)$/.test(strippedTail.stem)) {
		const hit = matchFirstPredicate(
			raw,
			parts,
			[`${strippedTail.stem}다`, getBIrregularLemma(strippedTail.stem)],
			lookup,
			tailModNote,
		);
		if (hit) return hit;
	}

	for (const rule of verbRules) {
		if (MODIFIER_ONLY_ENDINGS.has(rule.baseSuffix)) continue;
		if (rule.suffix.startsWith("오")) {
			const compoundO = lookup(`${rule.stem}오다`);
			if (compoundO && isPredicateHit(compoundO)) continue;
		}
		const hit = findPredicateToken(
			raw,
			parts,
			rule.stem,
			rule.suffix,
			lookup,
			`-${rule.suffix} (${rule.note})`,
			"regular",
			rule.baseSuffix === "지",
		);
		if (hit) return hit;
	}

	for (const rule of verbRules) {
		if (!MODIFIER_ONLY_ENDINGS.has(rule.baseSuffix)) {
			const hit = findPredicateToken(
				raw,
				parts,
				rule.stem,
				rule.suffix,
				lookup,
				`-${rule.suffix} (${rule.note})`,
				"irregular",
			);
			if (hit) return hit;
		}

		for (const [endings, codaChar] of [
			[RIEUL_MODIFIER_ENDINGS, "ㄹ"],
			[NIEUN_MODIFIER_ENDINGS, "ㄴ"],
		] as const) {
			if (!endings.has(rule.baseSuffix)) continue;
			const stripped = stripLastFinalConsonant(rule.stem);
			if (stripped?.final !== codaChar) continue;

			// Test intact ㄹ-stem before ㄹ-deletion (fixes 살만한/살것이라 -> 살다, 말것이며 -> 말다, 알까 -> 알다).
			if (codaChar === "ㄹ") {
				const intact = findPredicateToken(
					raw,
					parts,
					rule.stem,
					rule.suffix,
					lookup,
					`-${rule.suffix} (${rule.note})`,
					"regular",
				);
				if (intact) return intact;
			}

			if (rule.baseSuffix === "들" && stripped.stem.length < 2) continue;
			const hit = findPredicateToken(
				raw,
				parts,
				stripped.stem,
				codaChar,
				lookup,
				`-${codaChar}${rule.suffix} (${rule.note})`,
				"both",
			);
			if (hit) return hit;
		}
	}

	if (strippedTail?.final === "ㄻ") {
		const hit = matchFirstPredicate(
			raw,
			parts,
			[withRieulLemma(word)],
			lookup,
			"-ㅁ (nominalizer)",
		);
		if (hit) return hit;
	}
	if (strippedTail && tailModNote) {
		return matchFirstPredicate(
			raw,
			parts,
			[withRieulLemma(strippedTail.stem)],
			lookup,
			tailModNote,
		);
	}

	return null;
}

function findNounHaFallback(
	raw: string,
	parts: TokenParts,
	verbRules: readonly ExpandedVerbRule[],
	passes: ReadonlyArray<{ lookup: EntryLookup }>,
): GlossToken | null {
	for (const rule of verbRules) {
		if (!rule.stem.endsWith("하") || rule.stem.length < 3) continue;
		const nounRoot = rule.stem.slice(0, -1);
		for (const { lookup } of passes) {
			const hit = lookup(nounRoot);
			if (hit && isNominalHit(hit, nounRoot)) {
				const noteSuffix = rule.stemPatch === "하" ? rule.suffix : `하${rule.suffix}`;
				return makeToken(parts, raw, nounRoot, hit, `-${noteSuffix} (${rule.note})`);
			}
		}
	}
	return null;
}

function isWordChar(code: number): boolean {
	return (
		(code >= 0xac00 && code <= 0xd7a3) ||
		(code >= 0x30 && code <= 0x39) ||
		(code >= 0x41 && code <= 0x5a) ||
		(code >= 0x61 && code <= 0x7a)
	);
}

function splitPunctuation(raw: string): TokenParts {
	let start = 0;
	while (start < raw.length && !isWordChar(raw.charCodeAt(start))) start++;
	let end = raw.length;
	while (end > start && !isWordChar(raw.charCodeAt(end - 1))) end--;
	for (let i = start + 1; i < end; i++) {
		const ch = raw[i];
		if (ch === "(" || ch === ")" || ch === "」") {
			end = i;
			break;
		}
	}
	return {
		leadPunct: raw.slice(0, start),
		word: raw.slice(start, end),
		trailPunct: raw.slice(end),
	};
}

function ownEntry(map: LexiconMap): EntryLookup {
	return (key) => (Object.hasOwn(map, key) ? map[key] : undefined);
}

const GLOSSARY_LOOKUP = ownEntry(BIBLICAL_GLOSSARY);

export function analyzeKoreanWord(raw: string, lexicon: LexiconMap = {}): GlossToken {
	const parts = splitPunctuation(raw);
	const { word } = parts;

	if (!word || !containsHangul(word)) {
		return { raw, ...parts, lemma: word, gloss: "", matched: false };
	}

	const lexiconLookup = ownEntry(lexicon);
	const combinedLookup: EntryLookup = (key) => GLOSSARY_LOOKUP(key) ?? lexiconLookup(key);
	const nominalCandidates = collectNominalCandidates(word);
	let cachedVerbRules: ExpandedVerbRule[] | undefined;
	const getVerbRules = () => (cachedVerbRules ??= expandVerbRules(word));

	let combinedVerbComputed = false;
	let combinedVerbCache: GlossToken | null = null;
	const getCombinedVerbMatch = () => {
		if (!combinedVerbComputed) {
			combinedVerbComputed = true;
			combinedVerbCache = matchVerbOrModifier(raw, parts, getVerbRules(), combinedLookup);
		}
		return combinedVerbCache;
	};

	if (BARE_VERB_MODIFIER_PREFER.has(word)) {
		const bareMod = getCombinedVerbMatch();
		if (bareMod) return bareMod;
	}

	const passes: ReadonlyArray<{ lookup: EntryLookup; allowSingleChar: boolean }> = [
		{ lookup: GLOSSARY_LOOKUP, allowSingleChar: true },
		{ lookup: lexiconLookup, allowSingleChar: false },
	];

	for (const { lookup, allowSingleChar } of passes) {
		if (allowSingleChar || word.length >= 2) {
			const exact = lookup(word);
			if (exact) return makeToken(parts, raw, word, exact);
		}
		const nominal = matchDirectNominalRules(
			raw,
			parts,
			nominalCandidates,
			lookup,
			allowSingleChar,
			combinedLookup,
			getCombinedVerbMatch,
		);
		if (nominal) return nominal;
		const verb = matchVerbOrModifier(raw, parts, getVerbRules(), lookup);
		if (verb) return verb;
	}

	for (const { lookup, allowSingleChar } of passes) {
		const derived = matchDerivedNominalRules(
			raw,
			parts,
			nominalCandidates,
			lookup,
			allowSingleChar,
			combinedLookup,
		);
		if (derived) return derived;
	}

	const nounHa = findNounHaFallback(raw, parts, getVerbRules(), passes);
	if (nounHa) return nounHa;

	for (const rule of SORTED_PARTICLE_RULES) {
		if (word.endsWith(rule.suffix) && word.length > rule.suffix.length) {
			const stem = word.slice(0, -rule.suffix.length);
			if (!matchesCodaReq(stem, rule.codaReq)) continue;
			return {
				raw,
				...parts,
				lemma: stem,
				gloss: `root: ${stem} (see English verse above)`,
				grammarNote: `${rule.suffix} (${rule.note})`,
				matched: false,
			};
		}
	}

	return { raw, ...parts, lemma: word, gloss: "see aligned English verse", matched: false };
}

export function analyzeKoreanVerse(text: string, lexicon: LexiconMap = {}): GlossToken[] {
	const trimmed = text.trim();
	return trimmed ? trimmed.split(/\s+/).map((raw) => analyzeKoreanWord(raw, lexicon)) : [];
}

export interface ChapterAnalysisResult {
	tokensByVerse: Map<number, GlossToken[]>;
	footnotes: FootnoteVocabEntry[];
	grammarNotes: KrvGrammarNote[];
}

export function analyzeKoreanChapter(
	koreanVerses: VerseEntry[],
	lexicon: LexiconMap = {},
): ChapterAnalysisResult {
	const tokensByVerse = new Map<number, GlossToken[]>();
	const vocabByLemma = new Map<string, FootnoteVocabEntry>();
	const wordsForGrammar: Array<{
		verse: number;
		words: Array<{ word: string; isPredicate: boolean }>;
	}> = [];

	for (const verseEntry of koreanVerses) {
		const tokens = analyzeKoreanVerse(verseEntry.text, lexicon);
		const verseWords: Array<{ word: string; isPredicate: boolean }> = [];

		for (const token of tokens) {
			if (!token.word || !containsHangul(token.word)) continue;
			const isPredicate =
				!token.matched || Boolean(token.grammarNote) || token.pos === "verb" || token.pos === "adj";
			verseWords.push({ word: token.word, isPredicate });

			if (!token.matched || !token.gloss) continue;

			const entryId = `vocab-${token.lemma}`;
			token.footnoteId = entryId;

			let entry = vocabByLemma.get(token.lemma);
			if (!entry) {
				entry = {
					id: entryId,
					lemma: token.lemma,
					surfaceForms: [token.word],
					verses: [verseEntry.verse],
					gloss: token.gloss,
					hanja: token.hanja,
					pos: token.pos,
					grammarNote: token.grammarNote,
				};
				vocabByLemma.set(token.lemma, entry);
			} else {
				if (!entry.surfaceForms.includes(token.word)) entry.surfaceForms.push(token.word);
				if (!entry.verses.includes(verseEntry.verse)) entry.verses.push(verseEntry.verse);
				if (!entry.pos && token.pos) entry.pos = token.pos;
				// Avoid attaching the first occurrence's particle/ending note when forms diverge.
				if (entry.grammarNote !== token.grammarNote) entry.grammarNote = undefined;
			}
		}

		tokensByVerse.set(verseEntry.verse, tokens);
		wordsForGrammar.push({ verse: verseEntry.verse, words: verseWords });
	}

	return {
		tokensByVerse,
		footnotes: Array.from(vocabByLemma.values()),
		grammarNotes: detectKrvGrammarNotes(wordsForGrammar),
	};
}
