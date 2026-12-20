# Operators for a science-and-mathematics observer

The direction: a model that does science — one that says when it does not
know, marks a conjecture AS a conjecture, and holds operators that both
GENERATE conjectures and try to kill them.

Four things already in the system make this a short walk rather than a new
project:

- **Every answer carries a derivation trace** — the rule ids that produced
  it. That is a proof object, and it is what separates a result from an
  assertion.
- **The engine already declines.** The story engine answers exactly or
  declines; the logic deck already has `logic.undetermined`, a rule whose
  whole job is to say "this does not follow either way". A conjecture is
  what you emit when the accounting does not close but a pattern is still
  visible — the same instinct, one step further.
- **Corroboration is already a calculus over provenance.** Single-source
  speaks hedged, world-confirmed speaks flatly. That is the
  conjecture/established axis wearing a different label.
- **Rule induction already IS conjecture-and-validation.** `nat.gcd` is the
  miniature: a family the observer must induce from graded exercises,
  MDL-scored, held-out checked, hedged until the world agrees, STOPPED
  rather than deleted when refuted.

## 0. The prerequisite: quantities carry dimensions

Half the validators below are impossible without it, and it is the cheapest
thing on this page. Today a quantity is a number plus a noun; `measurement.ts`
holds unit-conversion drills (whose multipliers are induced, not authored),
but nothing carries a dimension vector. Give every quantity an exponent
tuple over the base dimensions — length, mass, time, charge, temperature,
amount — with the rationals (#67) as the exponents, since √(L/g) needs a
half.

With that one addition, `check.units` and `conj.dim` become decidable, and
they are the two highest-yield operators here.

## 1. Generators — they propose

| Operator | What it does | How it is decided |
|---|---|---|
| `conj.transitive` | Closes a chain: A is-a B, B is-a C ⊢ A is-a C. Also part-of. | `chain.ts` already walks these. Cheap; needs `check.contradict` because the graph is noisy. |
| `conj.inherit` | Universal generalisation: every known X that is-a Y has property P ⊢ Y has-property P. | The classic bird/penguin case. Decided by `check.counter` against the negation store — which exists. |
| `conj.rule` | Induces a rewrite rule from graded input/output pairs. **Exists** for arithmetic drills; generalise it beyond the drill families. | MDL score + held-out check. The strongest piece already built. |
| `conj.law` | Fits an EXACT law to a table of quantities: y = k·xⁿ, y = k·x + c, with rational k and n. | Propose only on an exact fit (or inside stated measurement error). Kepler's third law is in reach; a float-fitted curve is not a conjecture, it is a shrug. |
| `conj.dim` | Dimensional analysis: given a target dimension and the available quantities, propose the unique power-product that matches. Buckingham-π lite. | Decidable, linear algebra over rationals. Produces real physics ("period ∝ √(L/g)") and never produces dimensional nonsense. |
| `conj.explain` | Abduction: given an observation the deck cannot derive, find the SMALLEST premise that would make it derivable. | "What would I have to believe for this to follow?" The deepest operator here, and the one that most looks like science. MDL picks between candidates. Build it last — it needs the refuters as filters. |
| `conj.analogy` | A:B :: C:? over the relation graph. | Generates a great deal and justifies little. Only worth building behind the strongest refuters, and worth marking as the weakest class of conjecture. |

## 2. Refuters — they try to kill the proposal

This half is the product. A generator without its refuter is a fluent
nonsense machine, which is the exact failure this project exists to avoid.

| Operator | What it does | Note |
|---|---|---|
| `check.derive` | Can the conjecture be PROVED from the existing decks? | If yes it was never a conjecture — promote it to derived, with the trace. Sharpest of the lot, and it reuses the rewrite engine unchanged. |
| `check.contradict` | Does it contradict a stored fact or a recorded denial? | The negation store is already ingested and already used by the answer layer. |
| `check.counter` | Enumerate known instances of the class and test each. | Decides universals. One counterexample retires the conjecture — and the counterexample is kept WITH it. |
| `check.units` | Reject any proposed equation whose sides have different dimensions. | Decidable, and it kills a large fraction of junk before anything expensive runs. |
| `check.holdout` | Test on data withheld from the generator. | **Exists** inside rule induction; lift it out so every generator can use it. |
| `check.magnitude` | Is the value inside known bounds for that kind of quantity? | Needs a small curated bounds table (a human mass is 1–200 kg). Catches unit slips and arithmetic errors that pass every other check. |
| `check.limits` | Does the law behave at 0, at ∞, and under a symmetry swap? | The physicist's reflex, and decidable through the rewrite engine for simple forms. |
| `check.independent` | Does the conjecture actually COMPRESS the data, or is it a restatement of a premise? | MDL again. Stops the engine from "discovering" its own inputs. |

## 3. Epistemic operators — they say what kind of claim this is

| Operator | What it does |
|---|---|
| `say.conjecture` | The speech act, alongside memorized / operator / creative / ask / decline. Its provenance is not a trace but: what it generalises FROM, how many refutation attempts it survived, and its status (open / supported / refuted / promoted). |
| `say.falsifier` | Names the observation that would refute it. **A conjecture that cannot name one is not a scientific claim, and should be labelled unfalsifiable rather than quietly asserted.** |
| `say.scope` | The domain where the claim is made — and, explicitly, where it is not. Most wrong generalisations are right somewhere. |
| `say.promote` / `say.retire` | Conjecture → derived (a proof arrived), or → refuted (a counterexample arrived). Never deleted: the refutation is part of the record, exactly as a stopped rule is kept. |

## 4. Mathematics-specific

| Operator | What it does |
|---|---|
| `proof.smallmodel` | Try n = 0…N before attempting anything clever. The cheapest refuter in mathematics, and it should run first, always. |
| `proof.induct` | Base case plus step, both through the rewrite engine. Peano makes this genuinely available. |
| `proof.cases` | Finite case split, each branch derived. |
| `alg.normal` | Are two expressions the same? Normal-form equivalence — partly in the ALG deck already. |

## Build order

Never a generator without its refuter, in the same piece of work.

1. **Dimensions on quantities** (the prerequisite). — **built**, 2026-09-19
   (`teacher/science/dimensions.ts`, TASKS #94).
2. **`conj.dim` + `check.units`** — the pair where validation is decidable,
   so the first conjectures the system makes are ones it can defend. —
   **built** (`conjDim.ts`, `checkUnits.ts`, TASKS #95).
3. **`say.conjecture` + `say.falsifier`** — the speech act, before there is
   any volume of conjectures to mislabel. — **built as a record**
   (`conjecture.ts`, TASKS #96); it is not yet an answer MODE, which is
   TASKS #97.
4. **`conj.inherit` + `check.counter`** — the first genuinely inductive
   claim, judged against the denials already in the store. — **built**
   (`conjInherit.ts`, `checkCounter.ts`, TASKS #98).
5. **`conj.law` + `check.limits` + `check.magnitude`**. — **built**
   (`conjLaw.ts`, `checkMagnitude.ts`, TASKS #99); `check.limits`' symmetry
   swap needs a two-variable law and is not built.
6. **`proof.smallmodel` + `proof.induct`** — the mathematics side. —
   **built** (`proofs.ts`, TASKS #100); `proof.cases` and `alg.normal` are
   not.
7. **`conj.explain`** — last, with everything above as its filter. —
   **built** with `check.derive` (`conjExplain.ts`, TASKS #101); the
   candidate premises are supplied, not generated.

## Two honest warnings

**The knowledge is ConceptNet-grade.** `conj.inherit` over a commonsense
graph will produce mostly junk, confidently. For this direction a small
curated set of science facts that carry units beats a large commonsense
graph, and narrowing the domain is not a compromise — it is what makes
validation decidable.

**Generators are cheap and refuters are expensive**, so the pressure will
always be to ship the generator first and "add validation later". That
ordering produces a system that sounds like a scientist and is not one.

## What is built, and what is not (2026-09-19)

All seven steps of the build order are in `apps/web/src/teacher/science/`,
89 tests green. **Built:** `conj.dim`, `conj.inherit`, `conj.law`,
`conj.explain`; `check.units`, `check.counter`, `check.limits`,
`check.magnitude`, `check.derive`; `say.conjecture`, `say.falsifier`,
`say.scope`, `say.promote`, `say.retire`; `proof.smallmodel`,
`proof.induct`.

### What counts as "known science" (ruled 2026-09-19)

**The observer's own ingested graph — never an external oracle.** A refuter
may hold judgement; it may not hold knowledge. Concretely: a unit's
dimension is authored (that is the language of measurement), a unit's
conversion factor is not (the drills induce it — authoring it is the
`nat.gcd` mistake, TASKS #93); the quantities `conj.dim` reasons about come
from `measured-in` edges, not a list; and `check.magnitude`'s ranges are
taught or observed, with provenance, never constants in the operator. See
TASKS #102.

**Not built, and each one is a real gap rather than an oversight:**

- `conj.transitive` and `conj.analogy` — the two generators whose output is
  cheapest and least justified. They need `check.contradict` first.
- `check.contradict` — the negation store is already ingested and already
  used by the answer layer, so this is wiring rather than design.
- `check.holdout` — exists inside rule induction; the work is lifting it out
  so every generator can use it.
- `check.independent` — the MDL test that stops the engine "discovering" its
  own inputs. `conj.inherit` has a cheap version of it (it refuses a property
  the class already states) and `conj.explain` has another (smallest premise
  in bits); the general operator is not written.
- `proof.cases` and `alg.normal`.
- The symmetry half of `check.limits` — it needs a law of two variables.
- **A conjecture is not yet an answer mode** (TASKS #97). This is the one
  that turns the set from a library into a way the observer talks.
- **The three knowledge ports are not plugged in** (TASKS #103): learned
  conversion factors, the live `measured-in` edges, and teaching the
  magnitude sentences. Until they are, the operators are honest but nearly
  mute — the right failure, and still a failure.
