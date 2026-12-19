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
	/** Partial stem restored after stripping (e.g. "했" -> "하"). */
	stemPatch?: string;
	/** Phonological 받침 requirement on the preceding stem (for particles/copulas). */
	codaReq?: CodaReq;
}

type RuleSpec = readonly [suffix: string, note: string, stemPatch?: string, codaReq?: CodaReq];

function toRules(kind: SuffixRule["kind"], specs: readonly RuleSpec[]): SuffixRule[] {
	return specs.map(([suffix, note, stemPatch, codaReq]) => ({
		suffix,
		note,
		kind,
		stemPatch,
		codaReq,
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

const BARE_COPULA_SPECS: readonly RuleSpec[] = [
	["시로소이다", "'is indeed' (polite hon. KRV)"],
	["시니이다", "'you are / it is' (polite hon.)"],
	["시니이까", "'are you / is it ...?' (polite hon. question)"],
	["시리이까", "'shall ... be?' (polite hon. question)"],
	["시니라", "'is / are' (hon. declarative)"],
	["시리라", "'shall be' (hon. declarative)"],
	["시로다", "'is indeed!' (hon. exclamatory)"],
	["시며", "'is ... and' (hon.)"],
	["시고", "'is ... and' (hon.)"],
	["시매", "'since [it] is' (hon.)"],
	["시되", "'though / is' (hon.)"],
	["시니", "'because [it] is' (hon.)"],
	["시요", "'is' (hon.)"],
	["시라", "'is' (hon. declarative)"],
	["시냐", "'is ...?' (hon. question)"],
	["시뇨", "'is ...?' (hon. archaic question)"],
	["시랴", "'would ... be?' (hon. rhetorical)"],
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
	["오며", "'is ... and' (humble KRV)"],
	["오니", "'since [it] is' (humble KRV)"],
	["오나", "'though [it] is' (humble KRV)"],
	["오매", "'when/since [it] is' (humble KRV)"],
	["오되", "'though [it] is' (humble KRV)"],
	["며", "'is ... and'"],
	["요", "'is ... and'"],
	["라", "'is / called'"],
	["냐", "'is it ...?' (question)"],
	["뇨", "'is it ...?' (archaic KRV question)"],
	["랴", "'would it be ...?' (rhetorical)"],
];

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

const HUMBLE_O_TAILS: readonly (readonly [tail: string, note: string])[] = [
	["오니", "humble 'for / since'"],
	["오나", "humble 'but / though'"],
	["오며", "humble 'and'"],
	["오매", "humble 'when / since'"],
	["오되", "humble 'though / saying'"],
];

const HUMBLE_OPT_TAILS: readonly RuleSpec[] = [
	["옵나이다", "humble polite declarative"],
	["옵나이까", "humble polite question"],
	["옵나니", "humble 'for / since'"],
	["옵소서", "humble polite request ('please')"],
	["오리이다", "humble polite future declarative"],
	["오리이까", "humble polite future question"],
	["오리라", "humble future declarative"],
	["오리니", "humble future connective"],
	...HUMBLE_O_TAILS,
];

const PAST_ENDINGS: readonly RuleSpec[] = [
	...NOMINALIZER_CASE_TAILS.map(([tail, note]): RuleSpec => [`음${tail}`, `past ${note}`]),
	["음이로구나", "past nominalizer + exclamatory"],
	["음이러라", "past nominalizer + literary 'was'"],
	["음이더라", "past nominalizer + observed 'was'"],
	["음이로다", "past nominalizer + 'is indeed!'"],
	["음이어늘", "past nominalizer + 'when / though'"],
	["음인지라", "past nominalizer + 'because / since'"],
	["음인즉", "past nominalizer + 'since / if'"],
	["음이여", "past nominalizer + exclamatory"],
	["음으로", "past nominalizer + 'by / through'"],
	["으므로", "past + 'because'"],
	["을찌라도", "past + 'even though' (archaic KRV)"],
	["을지라도", "past + 'even though'"],
	["는고로", "past + 'because' (archaic KRV)"],
	["는지라", "past + 'because / since'"],
	["는데", "past + 'while / and'"],
	["는지", "past indirect question ('whether')"],
	["는고", "past archaic question"],
	["거니와", "past + 'indeed, yet'"],
	["거든", "past conditional ('if / when')"],
	["은즉", "past + 'since / when'"],
	["은들", "past concessive ('even if ... had')"],
	["으매", "past + 'when / since'"],
	["으되", "past + 'though / saying'"],
	["으면", "past conditional ('if ... had')"],
	["으리이다", "past + polite presumption"],
	["으리이까", "past polite rhetorical question"],
	["으리로다", "past exclamatory presumption"],
	["으리라", "past presumption ('would have')"],
	["으리니", "past presumption connective"],
	["으리요", "past + rhetorical ('would ...?')"],
	["겠느니라", "past conjectural declarative"],
	["겠느냐", "past conjectural question"],
	["겠느뇨", "past conjectural archaic question"],
	["겠도다", "past conjectural exclamatory"],
	["겠노라", "past conjectural 1st-person"],
	["겠으니", "past conjectural + 'so / since'"],
	["겠으며", "past conjectural + 'and'"],
	["겠다", "past conjectural ('would have')"],
	["었느니라", "double-past declarative"],
	["었나이다", "double-past polite declarative"],
	["었나이까", "double-past polite question"],
	["었노라", "double-past 1st-person declarative"],
	["었노니", "double-past 1st-person 'for I ...'"],
	["었나니", "double-past + 'for / since'"],
	["었더라", "double-past observed"],
	["었더니", "double-past + 'and then'"],
	["었도다", "double-past exclamatory"],
	["었으니", "double-past + 'so / since'"],
	["었으나", "double-past + 'but / though'"],
	["었으며", "double-past + 'and'"],
	["었던", "double-past retrospective modifier"],
	["었고", "double-past + 'and'"],
	["었다", "double-past tense"],
	...HUMBLE_O_TAILS.map(([tail, note]): RuleSpec => [`사${tail}`, `past ${note}`]),
	["나이다", "past polite declarative"],
	["나이까", "past polite question"],
	["도다", "past exclamatory"],
	["느니라", "past declarative"],
	["느냐", "past question"],
	["느뇨", "past archaic question"],
	["느니", "past + 'since'"],
	["거늘", "past + 'when / since'"],
	["노라", "1st-person past declarative"],
	["노니", "1st-person past 'for I ...'"],
	["나니", "past + 'for / since'"],
	["더면", "past counterfactual ('if ... had')"],
	["던들", "past counterfactual ('if ... had')"],
	["더라", "past observed"],
	["더니", "past + 'and then'"],
	["다가", "past + 'and then'"],
	["다고", "past quotative ('that ...')"],
	["구나", "past exclamatory ('how ...!')"],
	["으니", "past + 'so / since'"],
	["으나", "past + 'but / though'"],
	["으며", "past + 'and'"],
	["던", "past retrospective modifier"],
	["는", "past modifier (KRV)"],
	["을", "past conditional/temporal modifier"],
	["고", "past + 'and'"],
	["다", "past tense"],
];

const COPULA_RULES: readonly SuffixRule[] = toRules("copula", [
	...BARE_COPULA_SPECS.map(([suffix, note]): RuleSpec => [suffix, note, undefined, "vowel"]),
	...BARE_COPULA_SPECS.map(([suffix, note]): RuleSpec => [`이${suffix}`, note]),
	...PAST_ENDINGS.map(([tail, note]): RuleSpec => [`이었${tail}`, `copula ${note}`]),
	...PAST_ENDINGS.map(([tail, note]): RuleSpec => [
		`였${tail}`,
		`copula ${note}`,
		undefined,
		"vowel",
	]),
	["이리로다", "'will surely be!'"],
	["이리라", "'shall be' (declarative)"],
	["이리니", "'for ... shall be'"],
	...NOMINALIZER_CASE_TAILS.map(([tail, note]): RuleSpec => [`임${tail}`, `copula ${note}`]),
	["임이여", "copula nominalizer + exclamatory"],
	["임이로다", "copula nominalizer + 'is indeed!'"],
	["임이니", "copula nominalizer + 'for / since'"],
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
	["라야", "'only if [it] is'", undefined, "vowel"],
	["이면", "'if [it] is'"],
	["인줄", "'that [it] is'"],
	["이고", "'is ... and'"],
	["이니", "'because [it] is'"],
	["러라", "'was / indeed' (literary)", undefined, "vowel"],
	["인", "'who/which is' (copula modifier)"],
]);

const HONORIFIC_SI_ENDINGS: readonly RuleSpec[] = [
	...PAST_ENDINGS.map(([tail, note]): RuleSpec => [`셨${tail}`, `-시- (hon.) + ${note}`]),
	...HUMBLE_OPT_TAILS.map(([tail, note]): RuleSpec => [`시${tail}`, `-시- (hon.) + ${note}`]),
	["시겠느니라", "-시- (hon.) + future declarative"],
	["시겠느냐", "-시- (hon.) + future question"],
	["시겠느뇨", "-시- (hon.) + future archaic question"],
	["시겠나이다", "-시- (hon.) + polite future declarative"],
	["시겠나이까", "-시- (hon.) + polite future question"],
	["시겠노라", "-시- (hon.) + 1st-person resolve"],
	["시겠도다", "-시- (hon.) + future exclamatory"],
	["시겠는지라", "-시- (hon.) + future 'because / since'"],
	["시겠으니", "-시- (hon.) + future 'so / since'"],
	["시겠으며", "-시- (hon.) + future 'and'"],
	["시겠으나", "-시- (hon.) + future 'but / though'"],
	["시겠고", "-시- (hon.) + future 'and'"],
	["시겠다", "-시- (hon.) + future ('will')"],
	["시도소이다", "-시- (hon.) + polite exclamatory"],
	["시나이다", "-시- (hon.) + polite declarative"],
	["시니이다", "-시- (hon.) + polite declarative"],
	["시나이까", "-시- (hon.) + polite question"],
	["시니이까", "-시- (hon.) + polite question"],
	["시나니", "-시- (hon.) + 'for / since'"],
	["시느니라", "-시- (hon.) + timeless declarative"],
	["시느뇨", "-시- (hon.) + archaic question"],
	["시느냐", "-시- (hon.) + question"],
	["시는고로", "-시- (hon.) + 'because' (archaic KRV)"],
	["시는지라", "-시- (hon.) + 'because / since'"],
	["시는고", "-시- (hon.) + archaic question"],
	["시는가", "-시- (hon.) + question"],
	["신지라", "-시- (hon.) + 'because / since'"],
	["신줄을", "-시- (hon.) + 'that [one] did'"],
	["신지", "-시- (hon.) + 'whether / since'"],
	["신즉", "-시- (hon.) + 'since / when'"],
	["신들", "-시- (hon.) + concessive ('even if')"],
	["신대", "-시- (hon.) + 'when / as'"],
	["시므로", "-시- (hon.) + 'because / since'"],
	["시려나이까", "-시- (hon.) + polite intent question"],
	["시려나이다", "-시- (hon.) + polite intent declarative"],
	["시려느냐", "-시- (hon.) + intent question"],
	["시려니와", "-시- (hon.) + 'indeed, yet'"],
	["시려거든", "-시- (hon.) + 'if intending to'"],
	["시려고", "-시- (hon.) + 'in order to'"],
	["시려는", "-시- (hon.) + 'intending to'"],
	["시거니와", "-시- (hon.) + 'indeed, yet'"],
	["시거늘", "-시- (hon.) + 'when / since'"],
	["시거든", "-시- (hon.) + 'if / when'"],
	["시거나", "-시- (hon.) + 'whether ... or'"],
	["시면서", "-시- (hon.) + 'while doing'"],
	["시도록", "-시- (hon.) + 'so that / until'"],
	...NOMINALIZER_CASE_TAILS.map(([tail, note]): RuleSpec => [`심${tail}`, `-시- (hon.) + ${note}`]),
	["심으로", "-시- (hon.) + 'by doing'"],
	["시는도다", "-시- (hon.) + exclamatory"],
	["시도다", "-시- (hon.) + exclamatory"],
	["시니라", "-시- (hon.) + -니라 (declarative)"],
	["시리이다", "-시- (hon.) + polite future declarative"],
	["시리이까", "-시- (hon.) + polite future question"],
	["시리라", "-시- (hon.) + future declarative"],
	["시리니", "-시- (hon.) + future connective"],
	["시리로다", "-시- (hon.) + future exclamatory"],
	["시리요", "-시- (hon.) + rhetorical future"],
	["시랴", "-시- (hon.) + rhetorical question"],
	["시냐", "-시- (hon.) + question"],
	["시뇨", "-시- (hon.) + archaic question"],
	["시던", "-시- (hon.) + past modifier"],
	["시더라", "-시- (hon.) + past observed"],
	["시더니", "-시- (hon.) + 'and then'"],
	["시는데", "-시- (hon.) + 'while / when'"],
	["시면", "-시- (hon.) + 'if / when'"],
	["시매", "-시- (hon.) + -매 ('when / since')"],
	["시며", "-시- (hon.) + 'and / while'"],
	["시고", "-시- (hon.) + 'and'"],
	["시니", "-시- (hon.) + 'so / as'"],
	["시나", "-시- (hon.) + 'but / though'"],
	["시되", "-시- (hon.) + 'saying / but'"],
	["시사", "-시- (hon.) + archaic connective"],
	["시게", "-시- (hon.) + 'so that'"],
	["시지", "-시- (hon.) + negative/connective"],
	["시기에", "-시- (hon.) + 'when / to do'"],
	["시기를", "-시- (hon.) + 'to do'"],
	["시기로", "-시- (hon.) + 'to do'"],
	["시는", "-시- (hon.) + present modifier"],
	["신대로", "-시- (hon.) + 'according to'"],
	["신바", "-시- (hon.) + 'that which'"],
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
	["신", "-시- (hon.) + past modifier"],
	["심", "-시- (hon.) + nominalizer"],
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
	["니라", "declarative ('indeed')"],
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

const CONNECTIVE_PAIRS: readonly RuleSpec[] = [
	["다가", "'and then'"],
	["서는", "'after doing' + topic"],
	["야", "'must / only if'"],
	["도", "'even if / though'"],
	["서", "'because / and then'"],
];

const HUMBLE_SI_TAILS: readonly RuleSpec[] = [
	["옵시며", "humble -시- (hon.) + 'and'"],
	["옵시고", "humble -시- (hon.) + 'and'"],
	["옵시되", "humble -시- (hon.) + 'though / saying'"],
	["옵시니", "humble -시- (hon.) + 'so / since'"],
	["옵시매", "humble -시- (hon.) + 'when / since'"],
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

const VERB_ENDING_RULES: readonly SuffixRule[] = toRules("verb", [
	...HONORIFIC_SI_ENDINGS,
	...HONORIFIC_SI_ENDINGS.map(([tail, note]): RuleSpec => [`으${tail}`, note]),
	...HUMBLE_OPT_TAILS.map(([tail, note]): RuleSpec => [`사${tail}`, note]),
	...HUMBLE_SI_TAILS,
	...HUMBLE_OPT_TAILS,
	["삽나이까", "humble archaic question"],
	["도소이다", "polite archaic exclamatory"],
	["이니이다", "polite KRV declarative"],
	["음이니이다", "nominalizer + polite 'is'"],
	...EPENTHETIC_EU_ENDINGS.map(([tail, note]): RuleSpec => [`으${tail}`, note]),
	["겠느니라", "future/certainty declarative"],
	["겠느냐", "future/certainty question"],
	["겠느뇨", "future/certainty archaic question"],
	["겠나이다", "polite future declarative"],
	["겠나이까", "polite future question"],
	["겠노라", "1st-person resolve ('I will')"],
	["겠도다", "future exclamatory"],
	["겠는지라", "future + 'because / since'"],
	["겠는데", "future + 'while / and'"],
	["겠으므로", "future + 'because'"],
	["겠거니와", "future + 'indeed, yet'"],
	["겠거늘", "future/conjectural + 'when / since'"],
	["겠거든", "future + 'if / when'"],
	["겠는고", "future archaic question"],
	["겠다고", "future quotative ('that ... will')"],
	["겠으면", "future conditional ('if ... would')"],
	["겠으니", "future + 'so / since'"],
	["겠으며", "future + 'and'"],
	["겠으나", "future + 'but / though'"],
	["겠고", "future + 'and'"],
	["겠다", "future / 'will / would'"],
	...["였", "었", "았"].flatMap((tense) =>
		PAST_ENDINGS.map(([tail, note]): RuleSpec => [`${tense}${tail}`, note]),
	),
	...PAST_ENDINGS.map(([tail, note]): RuleSpec => [`했${tail}`, note, "하"]),
	...[...HUMBLE_SI_TAILS, ...HUMBLE_OPT_TAILS].map(([tail, note]): RuleSpec => [
		`하${tail}`,
		note,
		"하",
	]),
	["한고로", "'because' (archaic KRV)", "하"],
	["한지라", "'because / since'", "하"],
	["한즉", "'since / when'", "하"],
	["한대", "'when / as'", "하"],
	["한대로", "'according to'", "하"],
	["한바", "'that which'", "하"],
	["한것", "'the thing that'", "하"],
	["할것", "'that which will'", "하"],
	["하냐", "question ('do ...?')", "하"],
	["하므로", "'because / since'", "하"],
	["된바", "'that which is'", "되"],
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
	["거니와", "'indeed, yet / besides'"],
	["거나", "'whether ... or'"],
	["거든", "'if / when'"],
	["거늘", "archaic connective ('when / since')"],
	["건대", "'when considering'"],
	["는다", "present declarative"],
	["한다", "present declarative", "하"],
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
	["음", "nominalizer"],
	["서", "'and then / so'"],
	["여", "connective"],
	["아", "connective"],
	["어", "connective"],
	...EPENTHETIC_EU_ENDINGS,
]);

const byLongestSuffix = (a: SuffixRule, b: SuffixRule) => b.suffix.length - a.suffix.length;
const SORTED_PARTICLE_RULES: readonly SuffixRule[] = [...PARTICLE_RULES].sort(byLongestSuffix);
const SORTED_NOMINAL_RULES: readonly SuffixRule[] = [...PARTICLE_RULES, ...COPULA_RULES].sort(
	byLongestSuffix,
);
const SORTED_VERB_ENDING_RULES: readonly SuffixRule[] = [...VERB_ENDING_RULES].sort(
	byLongestSuffix,
);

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
	"고",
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
	return !entry.pos || entry.pos === "verb" || entry.pos === "adj";
}

function isNominalHit(entry: LexiconEntry, stem: string): boolean {
	if (DETERMINER_ONLY.has(stem)) return false;
	return (
		entry.pos !== "verb" && entry.pos !== "adj" && entry.pos !== "adv" && entry.pos !== "interj"
	);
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
	// Preceding syllable must have lost its ㅂ coda; only 돕다/곱다 take 1-syllable -와.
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

	// 으/은/을/음 endings only attach directly to consonant-final (non-ㄹ) stems.
	const lastCoda = stripLastFinalConsonant(rawStem);
	const blockedBeforeEu =
		isEuInitialEnding(suffix) && (lastCoda === null || lastCoda.final === "ㄹ");
	if (!blockedBeforeEu) pushUnique(candidates, `${rawStem}다`);

	pushStemContractions(candidates, rawStem);

	// Contracted past ㅆ: check direct open-vowel stem (싸다, 짜다) before ㅡ-irregular (쓰다).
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

function lookupNominalStem(
	raw: string,
	parts: TokenParts,
	stem: string,
	rule: SuffixRule,
	lookup: EntryLookup,
	allowSingleCharNoun: boolean,
	combinedLookup: EntryLookup,
): GlossToken | null {
	const checkDirect = (candidateStem: string, notePrefix = ""): GlossToken | null => {
		if (!allowSingleCharNoun && !isSafeLexiconNounStem(candidateStem)) return null;
		const hit = lookup(candidateStem);
		if (!hit || !isNominalHit(hit, candidateStem)) return null;

		// Prevent 1-char nouns + ambiguous suffixes (아/가/들/이고/...) from stealing valid verbs
		if (
			candidateStem.length === 1 &&
			!notePrefix &&
			(AMBIGUOUS_ONE_CHAR_NOMINAL_SUFFIXES.has(rule.suffix) || ONE_CHAR_VERB_PREFER.has(parts.word))
		) {
			if (matchVerbOrModifier(raw, parts, combinedLookup)) return null;
		}
		return makeToken(parts, raw, candidateStem, hit, `${notePrefix}${rule.suffix} (${rule.note})`);
	};

	const direct = checkDirect(stem);
	if (direct) return direct;

	// Generic plural 들 + any particle/copula (성읍들에, 자들로, 방백들이, 제자들에게)
	if (stem.endsWith("들") && stem.length >= 2) {
		const singular = stem.slice(0, -1);
		const pluralHit = checkDirect(singular, "들 (plural) + ");
		if (pluralHit) return pluralHit;
	}

	return null;
}

function matchDirectNominalRules(
	raw: string,
	parts: TokenParts,
	lookup: EntryLookup,
	allowSingleCharNoun: boolean,
	combinedLookup: EntryLookup,
): GlossToken | null {
	const { word } = parts;
	for (const rule of SORTED_NOMINAL_RULES) {
		if (!word.endsWith(rule.suffix) || word.length <= rule.suffix.length) continue;
		const stem = word.slice(0, -rule.suffix.length);
		if (!matchesCodaReq(stem, rule.codaReq)) continue;

		const isBareVowelCopula = rule.kind === "copula" && !rule.suffix.startsWith("이");
		if (
			isBareVowelCopula &&
			stem.length === 1 &&
			!BARE_COPULA_NOUN_PREFER.has(stem) &&
			matchVerbOrModifier(raw, parts, combinedLookup)
		) {
			continue;
		}

		// Prevent nouns ending in 리 + bare copula from stealing 1-char verbs + -리- future endings (치리라, 대리라)
		if (isBareVowelCopula && stem.length === 2 && stem.endsWith("리")) {
			const futureBase = combinedLookup(`${stem[0]}다`);
			if (futureBase && isPredicateHit(futureBase)) continue;
		}

		// Prevent 1-char vowel stems from matching bare copula modifier 인 (e.g. 나인 = Nain).
		if (rule.suffix === "인" && stem.length === 1 && !hasFinalConsonant(stem)) continue;

		// Prevent homograph nouns + copula/는/나/며/가 from stealing verbs (배우나, 만나니라, 건너가)
		if (
			(rule.kind === "copula" ||
				rule.suffix === "는" ||
				(rule.suffix === "나" && stem.length >= 2) ||
				rule.suffix === "며") &&
			!BARE_COPULA_NOUN_PREFER.has(stem) &&
			!(stem === "만나" && rule.suffix === "라") &&
			(!allowSingleCharNoun || isBareVowelCopula || rule.suffix === "나" || rule.suffix === "며")
		) {
			const directVerb =
				combinedLookup(`${stem}다`) ??
				(rule.suffix.startsWith("이") ? combinedLookup(`${stem}이다`) : undefined);
			if (
				directVerb &&
				isPredicateHit(directVerb) &&
				matchVerbOrModifier(raw, parts, combinedLookup)
			) {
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
			rule,
			lookup,
			allowSingleCharNoun,
			combinedLookup,
		);
		if (nominalHit) return nominalHit;
	}
	return null;
}

function matchDerivedNominalRules(
	raw: string,
	parts: TokenParts,
	lookup: EntryLookup,
	allowSingleCharNoun: boolean,
	combinedLookup: EntryLookup,
): GlossToken | null {
	const { word } = parts;
	for (const rule of SORTED_NOMINAL_RULES) {
		if (!word.endsWith(rule.suffix) || word.length <= rule.suffix.length) continue;
		const stem = word.slice(0, -rule.suffix.length);
		if (!matchesCodaReq(stem, rule.codaReq)) continue;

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

		// Coda nominalizer/modifier (-ㅁ, -ㄻ, and 2+ char -ㄴ/-ㄹ) + particle/copula
		const coda = stripLastFinalConsonant(stem);
		if (coda?.final === "ㄻ") {
			// Skip when stem itself is a real ㄻ-final verb/adj (e.g. 젊은 -> 젊다, not 절다 + -ㅁ + 은)
			const directLmPred = combinedLookup(`${stem}다`);
			if (!directLmPred || !isPredicateHit(directLmPred)) {
				// ㄹ-stem nominalizer (앎이라 -> 알다, 삶이 -> 살다, 베풂을 -> 베풀다)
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
			// Skip -ㅁ nominalizer when the unstripped stem itself is a real predicate (e.g. 남은 -> 남다)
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

function matchingVerbRules(word: string): Array<{ rule: SuffixRule; stem: string }> {
	const matched: Array<{ rule: SuffixRule; stem: string }> = [];
	for (const rule of SORTED_VERB_ENDING_RULES) {
		if (!word.endsWith(rule.suffix) || word.length <= rule.suffix.length) continue;
		matched.push({
			rule,
			stem: `${word.slice(0, -rule.suffix.length)}${rule.stemPatch ?? ""}`,
		});
	}
	return matched;
}

function matchVerbOrModifier(
	raw: string,
	parts: TokenParts,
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

	// Contracted past declarative -ㅆ다 (왔다, 갔다, 봤다, 섰다, 났다, 됐다, 쌌다)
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

	// Direct -ㄴ/-ㄹ/-ㅁ modifier/nominalizer on vowel/ㅂ-irregular stems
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

	// Try ALL regular verb suffix splits before irregular stems so regular verbs beat irregular steals.
	const matchedRules = matchingVerbRules(word);
	for (const { rule, stem } of matchedRules) {
		if (MODIFIER_ONLY_ENDINGS.has(rule.suffix)) continue;
		// Do not let bare humble 오- endings steal compound -오다 verbs (e.g. 나오니 -> 나오다, not 나다 + 오니).
		if (rule.suffix.startsWith("오")) {
			const compoundO = lookup(`${stem}오다`);
			if (compoundO && isPredicateHit(compoundO)) continue;
		}
		const hit = findPredicateToken(
			raw,
			parts,
			stem,
			rule.suffix,
			lookup,
			`-${rule.suffix} (${rule.note})`,
			"regular",
			rule.suffix === "지",
		);
		if (hit) return hit;
	}

	for (const { rule, stem } of matchedRules) {
		if (!MODIFIER_ONLY_ENDINGS.has(rule.suffix)) {
			const hit = findPredicateToken(
				raw,
				parts,
				stem,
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
			if (!endings.has(rule.suffix)) continue;
			const stripped = stripLastFinalConsonant(stem);
			if (
				stripped?.final === codaChar &&
				!((rule.suffix === "들" || rule.suffix === "바") && stripped.stem.length < 2)
			) {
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
	}

	// Fallback bare consonant modifier/nominalizer including ㄹ-deletion (만든 -> 만들다, 앎 -> 알다)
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
	passes: ReadonlyArray<{ lookup: EntryLookup }>,
): GlossToken | null {
	for (const { rule, stem } of matchingVerbRules(parts.word)) {
		if (!stem.endsWith("하") || stem.length < 3) continue;
		const nounRoot = stem.slice(0, -1);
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
	// Trim trailing inline annotations attached without space (e.g. "하소서(셀라)", "성결」이라").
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

	if (BARE_VERB_MODIFIER_PREFER.has(word)) {
		const bareMod = matchVerbOrModifier(raw, parts, combinedLookup);
		if (bareMod) return bareMod;
	}

	// Curated biblical glossary takes priority (including 1-char stems); general lexicon skips 1-char noise.
	const passes: ReadonlyArray<{ lookup: EntryLookup; allowSingleChar: boolean }> = [
		{ lookup: GLOSSARY_LOOKUP, allowSingleChar: true },
		{ lookup: lexiconLookup, allowSingleChar: false },
	];

	for (const { lookup, allowSingleChar } of passes) {
		if (allowSingleChar || word.length >= 2) {
			const exact = lookup(word);
			if (exact) return makeToken(parts, raw, word, exact);
		}
		const nominal = matchDirectNominalRules(raw, parts, lookup, allowSingleChar, combinedLookup);
		if (nominal) return nominal;
		const verb = matchVerbOrModifier(raw, parts, lookup);
		if (verb) return verb;
	}

	// Try derived nominalizers (-심/-음/-ㅁ/-ㄴ/-ㄹ + particle/copula) only after clean lexicon matches.
	for (const { lookup, allowSingleChar } of passes) {
		const derived = matchDerivedNominalRules(raw, parts, lookup, allowSingleChar, combinedLookup);
		if (derived) return derived;
	}

	// Only after failing to find a "-하다" verb in both passes, map 2+ char noun + 하 (e.g. 창조하 -> 창조)
	const nounHa = findNounHaFallback(raw, parts, passes);
	if (nounHa) return nounHa;

	// Fallback: strip probable particle so rare words still display a root guess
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
			}
		}

		tokensByVerse.set(verseEntry.verse, tokens);
		wordsForGrammar.push({ verse: verseEntry.verse, words: verseWords });
	}

	return {
		tokensByVerse,
		footnotes: [...vocabByLemma.values()],
		grammarNotes: detectKrvGrammarNotes(wordsForGrammar),
	};
}
