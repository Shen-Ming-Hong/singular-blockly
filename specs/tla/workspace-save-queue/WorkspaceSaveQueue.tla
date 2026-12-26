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
    MaxFailures,    \* failed disk writes
    Coalesce,       \* a waiting save takes the newer content instead of queueing again
    Barrier,        \* ... unless another transaction was queued after it
    RememberOwn,    \* the watcher recognises older own content
    RecheckInQueue  \* ... and compares again once pending writes finished

Saves == 1..MaxSaves
Opened == 0             \* content main.json had when the editor opened
Outside == MaxSaves + 1 \* external content the editor never wrote

VARIABLES
    disk,       \* [c |-> content, ext |-> last written from outside]
    queue,      \* waiting operations, oldest first
    mergeAt,    \* queue position of the save that may still take newer content (0 = none)
    pc,         \* "idle" | "main" (before the rename) | "bak" (main.json replaced)
    cur,        \* save being committed
    before,     \* main.json as it was when that commit started
    expected,   \* expectedInternalMainState
    own,        \* contents the editor wrote or loaded
    sent,       \* saves sent so far
    outcome,    \* what each caller was told
    committed,  \* newest save that reached the disk completely
    finished,   \* newest save whose turn is over
    timer,      \* a watcher event waits for its debounce
    rev,        \* observationRevision
    detected,   \* the last external write was handed to validation
    spurious,   \* own content was handed to validation
    ordered,    \* every transaction ran after exactly the saves sent before it
    externals, txns, failures

vars == <<disk, queue, mergeAt, pc, cur, before, expected, own, sent, outcome, committed,
          finished, timer, rev, detected, spurious, ordered, externals, txns, failures>>

NoSave == [n |-> 0, callers |-> {}]
Contents == 0..Outside
Disks == [c : Contents, ext : BOOLEAN]

TypeOK ==
    /\ disk \in Disks /\ before \in Disks
    /\ mergeAt \in 0..Len(queue)
    /\ pc \in {"idle", "main", "bak"}
    /\ expected \in Contents /\ own \subseteq Contents
    /\ outcome \in [Saves -> {"waiting", "ok", "failed"}]
    /\ \A i \in 1..Len(queue) : queue[i].op \in {"save", "txn", "check"}

Init ==
    /\ disk = [c |-> Opened, ext |-> FALSE] /\ before = disk
    /\ queue = <<>> /\ mergeAt = 0 /\ pc = "idle" /\ cur = NoSave
    /\ expected = Opened /\ own = {Opened}
    /\ sent = 0 /\ outcome = [n \in Saves |-> "waiting"]
    /\ committed = 0 /\ finished = 0
    /\ timer = FALSE /\ rev = 0 /\ detected = TRUE /\ spurious = FALSE /\ ordered = TRUE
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
    /\ UNCHANGED <<disk, pc, cur, before, expected, own, outcome, committed, finished, timer, rev,
                   detected, spurious, ordered, externals, txns, failures>>

\* runExclusiveWorkspaceTransaction by anything that is not an editor save
QueueTxn ==
    /\ txns < MaxTxns
    /\ txns' = txns + 1
    /\ queue' = Append(queue, Op("txn", sent, {}))
    /\ mergeAt' = IF Barrier THEN 0 ELSE mergeAt
    /\ UNCHANGED <<disk, pc, cur, before, expected, own, sent, outcome, committed, finished, timer, rev,
                   detected, spurious, ordered, externals, failures>>

Pop == /\ queue' = Tail(queue)
       /\ mergeAt' = IF mergeAt = 0 THEN 0 ELSE mergeAt - 1

RunTxn ==
    /\ pc = "idle" /\ queue # <<>> /\ Head(queue).op = "txn"
    /\ Pop
    /\ ordered' = (ordered /\ finished = Head(queue).n)
    /\ UNCHANGED <<disk, pc, cur, before, expected, own, sent, outcome, committed, finished, timer, rev,
                   detected, spurious, externals, txns, failures>>

(***************************************************************************)
(* commitValidDocument: write main.json, then main.json.bak                *)
(***************************************************************************)
StartSave ==
    /\ pc = "idle" /\ queue # <<>> /\ Head(queue).op = "save"
    /\ Pop
    /\ cur' = [n |-> Head(queue).n, callers |-> Head(queue).callers]
    /\ before' = disk /\ pc' = "main"
    /\ expected' = Head(queue).n /\ own' = own \cup {Head(queue).n}
    /\ UNCHANGED <<disk, sent, outcome, committed, finished, timer, rev, detected, spurious, ordered,
                   externals, txns, failures>>

RenameMain ==
    /\ pc = "main" /\ pc' = "bak"
    /\ disk' = [c |-> cur.n, ext |-> FALSE]
    /\ timer' = TRUE /\ rev' = rev + 1
    /\ UNCHANGED <<queue, mergeAt, cur, before, expected, own, sent, outcome, committed, finished,
                   detected, spurious, ordered, externals, txns, failures>>

Tell(result) == outcome' = [n \in Saves |-> IF n \in cur.callers THEN result ELSE outcome[n]]

FinishSave ==
    /\ pc = "bak" /\ pc' = "idle"
    /\ committed' = cur.n /\ finished' = cur.n
    /\ Tell("ok") /\ cur' = NoSave
    /\ UNCHANGED <<disk, queue, mergeAt, before, expected, own, sent, timer, rev, detected, spurious,
                   ordered, externals, txns, failures>>

\* either write fails: put the previous files back and reject
FailSave ==
    /\ pc \in {"main", "bak"} /\ failures < MaxFailures
    /\ failures' = failures + 1 /\ pc' = "idle"
    /\ disk' = before /\ expected' = before.c /\ own' = own \cup {before.c}
    /\ timer' = TRUE /\ rev' = rev + 1
    /\ finished' = cur.n
    /\ Tell("failed") /\ cur' = NoSave
    /\ UNCHANGED <<queue, mergeAt, before, sent, committed, detected, spurious, ordered, externals, txns>>

(***************************************************************************)
(* File watcher                                                            *)
(***************************************************************************)
\* An agent or git writes new content, or brings back content the editor saved earlier.
ExternalWrite ==
    /\ externals < MaxExternal
    /\ externals' = externals + 1
    /\ \E c \in (own \cup {Outside}) \ {disk.c} : disk' = [c |-> c, ext |-> TRUE]
    /\ detected' = FALSE
    /\ timer' = TRUE /\ rev' = rev + 1
    /\ UNCHANGED <<queue, mergeAt, pc, cur, before, expected, own, sent, outcome, committed, finished,
                   spurious, ordered, txns, failures>>

Validate == IF disk.ext THEN detected' = TRUE /\ UNCHANGED spurious
                        ELSE spurious' = TRUE /\ UNCHANGED detected

\* processObservedCandidate, 500 ms after the last event
Observe ==
    /\ timer /\ timer' = FALSE
    /\ CASE disk.c = expected -> UNCHANGED <<queue, detected, spurious>>
         [] disk.c # expected /\ RememberOwn /\ disk.c \in own ->
              /\ queue' = IF RecheckInQueue THEN Append(queue, Op("check", rev, {})) ELSE queue
              /\ UNCHANGED <<detected, spurious>>
         [] OTHER -> Validate /\ UNCHANGED queue
    /\ UNCHANGED <<disk, mergeAt, pc, cur, before, expected, own, sent, outcome, committed, finished, rev,
                   ordered, externals, txns, failures>>

\* isExpectedMainAfterPendingWrites; an outdated observation leaves it to the newer one
RunCheck ==
    /\ pc = "idle" /\ queue # <<>> /\ Head(queue).op = "check"
    /\ Pop
    /\ IF disk.c # expected /\ Head(queue).n = rev THEN Validate ELSE UNCHANGED <<detected, spurious>>
    /\ UNCHANGED <<disk, pc, cur, before, expected, own, sent, outcome, committed, finished, timer, rev,
                   ordered, externals, txns, failures>>

Progress == RunTxn \/ StartSave \/ RenameMain \/ FinishSave \/ Observe \/ RunCheck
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

\* External content left on disk is never ignored.
ExternalEditNoticed == (Quiet /\ disk.ext /\ disk.c # expected) => detected

\* However slow the disk is, at most one save waits between two transactions.
BacklogBounded ==
    LET Waiting(op) == Cardinality({i \in 1..Len(queue) : queue[i].op = op})
    IN Waiting("save") <= 1 + Waiting("txn")

\* Every save is answered.
EverySaveAnswered == \A n \in Saves : (sent >= n) ~> (outcome[n] # "waiting")
=============================================================================
