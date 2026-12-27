--------------------------- MODULE WorkspaceSaveQueue ---------------------------
(***************************************************************************)
(* Editor autosaves of blockly/main.json: the save queue, the coalescing   *)
(* of waiting saves, and how the file watcher tells the editor's own       *)
(* writes from external edits (AI agents, git).                            *)
(*                                                                         *)
(* Source of truth:                                                        *)
(*   src/services/workspaceCandidateService.ts  recordValidDocument /      *)
(*     commitValidDocument / processObservedCandidate                      *)
(*   src/webview/messageHandler.ts              handleSaveWorkspace        *)
(*                                                                         *)
(* A save is its arrival number, so a larger number is newer content.      *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
    MaxSaves,       \* saves sent by the editor
    MaxExternal,    \* external writes to main.json
    MaxTxns,        \* other exclusive transactions (validated candidate, recovery, seeding)
    MaxFailures,    \* writes that fail for a moment (file locked)
    Coalesce,       \* a waiting save takes the newer content instead of queueing again
    Barrier,        \* ... unless another transaction was queued after it
    Hold,           \* a save never replaces content it does not know (spec 090)
    Fallback        \* newest content fails: write the newest replaced save that works, then try again

Saves == 1..MaxSaves
Opened == 0             \* content main.json had when the editor opened
Outside == MaxSaves + 1 \* external content the editor never wrote

VARIABLES
    disk,       \* [c |-> content, ext |-> last written from outside]
    queue,      \* waiting operations, oldest first
    mergeAt,    \* queue position of the save that may still take newer content (0 = none)
    pc,         \* "idle" | "main" (before the rename) | "bak" (main.json replaced)
    unwritable, \* saves that can never be written (too large for the disk)
    cur,        \* merged saves being committed: n is written now, best was written before it
    before,     \* main.json as it was when that commit started
    expected,   \* expectedInternalMainState
    own,        \* contents the editor wrote or loaded
    sent,       \* saves sent so far
    outcome,    \* what each caller was told
    committed,  \* newest save that reached the disk completely
    finished,   \* newest save whose turn is over
    timer,      \* a watcher event waits for its debounce
    detected,   \* the last external write was handed to validation
    spurious,   \* own content was handed to validation
    overwrote,  \* an unknown external write was replaced
    ordered,    \* every transaction ran after exactly the saves sent before it
    externals, txns, failures

vars == <<disk, queue, mergeAt, pc, unwritable, cur, before, expected, own, sent, outcome, committed,
          finished, timer, detected, spurious, overwrote, ordered, externals, txns, failures>>

NoSave == [n |-> 0, callers |-> {}, best |-> 0]
Max(set) == CHOOSE x \in set : \A y \in set : y <= x
Contents == 0..Outside
Disks == [c : Contents, ext : BOOLEAN]

TypeOK ==
    /\ disk \in Disks /\ before \in Disks
    /\ mergeAt \in 0..Len(queue)
    /\ pc \in {"idle", "main", "bak"} /\ unwritable \subseteq Saves
    /\ expected \in Contents /\ own \subseteq Contents
    /\ outcome \in [Saves -> {"waiting", "ok", "failed", "held"}]
    /\ \A i \in 1..Len(queue) : queue[i].op \in {"save", "txn"}

Init ==
    /\ disk = [c |-> Opened, ext |-> FALSE] /\ before = disk
    /\ queue = <<>> /\ mergeAt = 0 /\ pc = "idle" /\ cur = NoSave
    /\ unwritable \in SUBSET Saves
    /\ expected = Opened /\ own = {Opened}
    /\ sent = 0 /\ outcome = [n \in Saves |-> "waiting"]
    /\ committed = 0 /\ finished = 0
    /\ timer = FALSE /\ detected = TRUE /\ spurious = FALSE /\ overwrote = FALSE /\ ordered = TRUE
    /\ externals = 0 /\ txns = 0 /\ failures = 0

Op(op, n, callers) == [op |-> op, n |-> n, callers |-> callers]

(***************************************************************************)
(* Queue                                                                   *)
(***************************************************************************)
\* handleSaveWorkspace -> recordValidDocument
Save ==
    /\ sent < MaxSaves
    /\ sent' = sent + 1
    /\ IF Coalesce /\ mergeAt # 0
         THEN /\ queue' = [queue EXCEPT ![mergeAt] = Op("save", sent', @.callers \cup {sent'})]
              /\ UNCHANGED mergeAt
         ELSE /\ queue' = Append(queue, Op("save", sent', {sent'}))
              /\ mergeAt' = Len(queue')
    /\ UNCHANGED <<disk, pc, unwritable, cur, before, expected, own, outcome, committed, finished, timer,
                   detected, spurious, overwrote, ordered, externals, txns, failures>>

\* runExclusiveWorkspaceTransaction by anything that is not an editor save
QueueTxn ==
    /\ txns < MaxTxns
    /\ txns' = txns + 1
    /\ queue' = Append(queue, Op("txn", sent, {}))
    /\ mergeAt' = IF Barrier THEN 0 ELSE mergeAt
    /\ UNCHANGED <<disk, pc, unwritable, cur, before, expected, own, sent, outcome, committed, finished, timer,
                   detected, spurious, overwrote, ordered, externals, failures>>

Pop == /\ queue' = Tail(queue)
       /\ mergeAt' = IF mergeAt = 0 THEN 0 ELSE mergeAt - 1

RunTxn ==
    /\ pc = "idle" /\ queue # <<>> /\ Head(queue).op = "txn"
    /\ Pop
    /\ ordered' = (ordered /\ finished = Head(queue).n)
    /\ UNCHANGED <<disk, pc, unwritable, cur, before, expected, own, sent, outcome, committed, finished, timer,
                   detected, spurious, overwrote, externals, txns, failures>>

(***************************************************************************)
(* commitValidDocument: write main.json, then main.json.bak                *)
(***************************************************************************)
StartSave ==
    /\ pc = "idle" /\ queue # <<>> /\ Head(queue).op = "save"
    /\ Pop
    /\ LET save == Head(queue)
       IN IF Hold /\ disk.c # expected
            THEN \* holdEditorSave: the save goes to a backup, the external content stays and is checked
                 /\ outcome' = [n \in Saves |-> IF n \in save.callers THEN "held" ELSE outcome[n]]
                 /\ finished' = Max(save.callers) /\ timer' = TRUE
                 /\ UNCHANGED <<cur, before, pc, expected, own>>
            ELSE /\ cur' = [n |-> save.n, callers |-> save.callers, best |-> 0]
                 /\ before' = disk /\ pc' = "main"
                 /\ expected' = save.n /\ own' = own \cup {save.n}
                 /\ UNCHANGED <<outcome, finished, timer>>
    /\ UNCHANGED <<disk, unwritable, sent, committed, detected, spurious, overwrote,
                   ordered, externals, txns, failures>>

\* External content the transaction neither read nor wrote.
Foreign == disk.ext /\ disk.c \notin {before.c, cur.n}

RenameMain ==
    /\ pc = "main" /\ (Hold => disk.c = before.c)
    /\ pc' = "bak"
    /\ disk' = [c |-> cur.n, ext |-> FALSE]
    /\ overwrote' = (overwrote \/ Foreign)
    /\ timer' = TRUE
    /\ UNCHANGED <<queue, mergeAt, unwritable, cur, before, expected, own, sent, outcome, committed,
                   finished, detected, spurious, ordered, externals, txns, failures>>

\* MainFileReplacedError: main.json changed after the commit read it.
HoldAtRename ==
    /\ pc = "main" /\ Hold /\ disk.c # before.c
    /\ pc' = "idle" /\ cur' = NoSave
    /\ finished' = Max(cur.callers)
    /\ outcome' = [n \in Saves |-> IF n \in cur.callers THEN "held" ELSE outcome[n]]
    /\ expected' = before.c /\ timer' = TRUE
    /\ UNCHANGED <<disk, queue, mergeAt, unwritable, before, own, sent, committed, detected,
                   spurious, overwrote, ordered, externals, txns, failures>>

\* Every caller up to the save that is on disk succeeded, the newer ones failed.
Answer(best) ==
    /\ pc' = "idle" /\ cur' = NoSave
    /\ finished' = Max(cur.callers)
    /\ outcome' = [n \in Saves |-> IF n \notin cur.callers THEN outcome[n]
                                   ELSE IF n <= best THEN "ok" ELSE "failed"]

\* The next attempt for the same callers; main.json holds content c again.
Attempt(n, c, best) ==
    /\ pc' = "main" /\ cur' = [cur EXCEPT !.n = n, !.best = best]
    /\ expected' = n /\ own' = own \cup {c, n}
    /\ UNCHANGED <<finished, outcome>>

FinishSave ==
    /\ pc = "bak" /\ cur.n \notin unwritable
    /\ committed' = cur.n
    /\ before' = IF Hold THEN [c |-> cur.n, ext |-> FALSE] ELSE disk
    /\ IF cur.n < Max(cur.callers)
         THEN Attempt(Max(cur.callers), cur.n, cur.n)
         ELSE Answer(cur.n) /\ UNCHANGED <<expected, own>>
    /\ UNCHANGED <<disk, queue, mergeAt, unwritable, sent, timer, detected, spurious, overwrote, ordered,
                   externals, txns, failures>>

\* either write fails: put the previous files back (never over external content), then try the save it replaced
PutBack ==
    /\ disk' = IF Hold /\ Foreign THEN disk ELSE before
    /\ overwrote' = (overwrote \/ (Foreign /\ ~Hold))
    /\ timer' = TRUE
    /\ LET older == {n \in cur.callers : n < cur.n}
       IN IF Fallback /\ cur.best = 0 /\ older # {}
            THEN Attempt(Max(older), before.c, 0)
            ELSE /\ Answer(cur.best)
                 /\ expected' = before.c /\ own' = own \cup {before.c}
    /\ UNCHANGED <<queue, mergeAt, unwritable, before, sent, committed, detected, spurious, ordered,
                   externals, txns>>

FailSave ==
    /\ pc \in {"main", "bak"} /\ failures < MaxFailures
    /\ failures' = failures + 1
    /\ PutBack

FailUnwritable ==
    /\ pc \in {"main", "bak"} /\ cur.n \in unwritable
    /\ UNCHANGED failures
    /\ PutBack

(***************************************************************************)
(* File watcher                                                            *)
(***************************************************************************)
\* An agent or git writes new content, or brings back content the editor saved earlier.
ExternalWrite ==
    /\ externals < MaxExternal
    /\ externals' = externals + 1
    /\ \E c \in (own \cup {Outside}) \ {disk.c} : disk' = [c |-> c, ext |-> TRUE]
    /\ detected' = FALSE
    /\ timer' = TRUE
    /\ UNCHANGED <<queue, mergeAt, pc, unwritable, cur, before, expected, own, sent, outcome, committed, finished,
                   spurious, overwrote, ordered, txns, failures>>

Validate == IF disk.ext THEN detected' = TRUE /\ UNCHANGED spurious
                        ELSE spurious' = TRUE /\ UNCHANGED detected

\* processObservedCandidate, 500 ms after the last event
Observe ==
    /\ timer /\ timer' = FALSE
    /\ IF disk.c = expected THEN UNCHANGED <<detected, spurious>> ELSE Validate
    /\ UNCHANGED <<disk, queue, mergeAt, pc, unwritable, cur, before, expected, own, sent, outcome, committed, finished,
                   overwrote, ordered, externals, txns, failures>>

Progress == RunTxn \/ StartSave \/ RenameMain \/ HoldAtRename \/ FinishSave \/ FailUnwritable \/ Observe
Next == Save \/ QueueTxn \/ FailSave \/ ExternalWrite \/ Progress

Spec == Init /\ [][Next]_vars /\ WF_vars(Progress)

(***************************************************************************)
(* Properties                                                              *)
(***************************************************************************)
Quiet == queue = <<>> /\ pc = "idle" /\ ~timer

\* A caller told "saved" has its content, or newer content, completely on disk.
SavedMeansOnDisk == \A n \in Saves : outcome[n] = "ok" => committed >= n

\* When everything settled and nobody else wrote the file, the last save is what is on disk.
LastSaveWins ==
    (Quiet /\ externals = 0 /\ sent > 0 /\ outcome[sent] = "ok") => disk.c = sent

\* A transaction sees exactly the saves that were sent before it.
OrderKept == ordered

\* The editor never validates (and freezes on) its own save.
NoSelfValidation == ~spurious

\* A save (or putting files back after a failed save) never replaces an external edit.
ExternalEditKept == ~overwrote

\* Saves are held back only because of an external edit.
HeldOnlyForExternal == (\E n \in Saves : outcome[n] = "held") => externals > 0

\* External content left on disk is never ignored.
ExternalEditNoticed == (Quiet /\ disk.ext /\ disk.c # expected) => detected

\* However slow the disk is, at most one save waits between two transactions.
BacklogBounded ==
    LET Waiting(op) == Cardinality({i \in 1..Len(queue) : queue[i].op = op})
    IN Waiting("save") <= 1 + Waiting("txn")

\* One short failure never costs the newest content when several saves share it.
MergedSurvivesOneFailure ==
    (unwritable = {} /\ failures <= 1 /\ outcome[MaxSaves] = "failed" /\ \A n \in Saves : outcome[n] # "held") => committed >= MaxSaves - 1

\* Content that can never be written leaves what writing every save would leave: the newest one that fits.
NewestWritableOnDisk ==
    (failures = 0 /\ externals = 0 /\ Quiet) =>
        /\ committed = Max({0} \cup (1..sent \ unwritable))
        /\ disk.c = committed

\* Every save is answered.
EverySaveAnswered == \A n \in Saves : (sent >= n) ~> (outcome[n] # "waiting")
=============================================================================
