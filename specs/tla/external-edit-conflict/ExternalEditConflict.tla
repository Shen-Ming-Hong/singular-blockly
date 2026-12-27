-------------------------- MODULE ExternalEditConflict --------------------------
(***************************************************************************)
(* The user edits blocks while an AI agent edits blockly/main.json         *)
(* (spec 090): held saves, the check before an external version is loaded, *)
(* the question to the user, and the copies that make every choice safe.   *)
(*                                                                         *)
(* Source of truth:                                                        *)
(*   src/services/workspaceCandidateService.ts  commitValidDocument /      *)
(*     decide / processValidatedCandidate / resolveConflict /              *)
(*     resumeConflict / restoreLiveWorkspace                               *)
(*   media/js/workspaceConflict.js              reportEditor /             *)
(*     noteLoaded / changedSinceReport                                     *)
(*                                                                         *)
(* A program is the set of edits it contains.                              *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
    MaxUser,        \* edits made in the editor
    MaxAi,          \* writes by the agent
    MaxReloads,     \* the editor is closed and opened again
    Hold,           \* a save never replaces content the editor does not know
    Recheck,        \* the editor refuses to load over edits made after its report
    Stale,          \* an external version without the user's saved edits asks the user
    SilentCopy,     \* ... and when that is not noticed, a copy is kept
    Record,         \* held saves and open questions are written to disk
    KeepAfterLoad   \* putting the screen back spares edits made after the load

User(n) == n
Ai(n) == 100 + n
Edits == {User(n) : n \in 1..MaxUser} \cup {Ai(n) : n \in 1..MaxAi}
Nothing == {999}    \* no program

VARIABLES
    screen, dirty,      \* the editor; dirty = the autosave has not run yet
    disk, timer,        \* main.json; timer = a watcher event waits
    known,              \* what the extension host last saw equal on both sides
    mine,               \* user edits saved since the last external load
    unsure,             \* just opened: edits saved before that are not known
    held,               \* save that was not written
    conflict,           \* [editor, external] while the user has to choose
    record,             \* user version named by the record file, survives a reload
    copies,             \* backups left for the user
    copy,               \* the version the agent works from
    pc, report, cand,   \* the external version being processed
    users, ais, reloads

vars == <<screen, dirty, disk, timer, known, mine, unsure, held, conflict, record, copies, copy,
          pc, report, cand, users, ais, reloads>>

None == [editor |-> Nothing, external |-> Nothing, live |-> FALSE]
Programs == SUBSET Edits
Asking == conflict # None

TypeOK ==
    /\ screen \in Programs /\ disk \in Programs /\ known \in Programs /\ copy \in Programs
    /\ mine \subseteq Edits /\ unsure \in BOOLEAN /\ copies \subseteq Programs
    /\ held \in Programs \cup {Nothing} /\ record \in Programs \cup {Nothing}
    /\ pc \in {"idle", "reported", "loading", "loaded"}

Init ==
    /\ screen = {} /\ dirty = FALSE /\ disk = {} /\ timer = FALSE /\ known = {} /\ mine = {} /\ unsure = FALSE
    /\ held = Nothing /\ conflict = None /\ record = Nothing /\ copies = {} /\ copy = {}
    /\ pc = "idle" /\ report = {} /\ cand = {}
    /\ users = 0 /\ ais = 0 /\ reloads = 0

(***************************************************************************)
(* The user and the agent                                                  *)
(***************************************************************************)
\* The question is modal, so no edits while it is open.
UserEdit ==
    /\ users < MaxUser /\ ~Asking
    /\ users' = users + 1 /\ screen' = screen \cup {User(users')} /\ dirty' = TRUE
    /\ UNCHANGED <<disk, timer, known, mine, unsure, held, conflict, record, copies, copy, pc, report, cand, ais, reloads>>

AgentRead ==
    /\ copy # disk /\ copy' = disk
    /\ UNCHANGED <<screen, dirty, disk, timer, known, mine, unsure, held, conflict, record, copies, pc, report, cand,
                   users, ais, reloads>>

AgentWrite ==
    /\ ais < MaxAi
    /\ ais' = ais + 1 /\ copy' = copy \cup {Ai(ais')} /\ disk' = copy' /\ timer' = TRUE
    /\ UNCHANGED <<screen, dirty, known, mine, unsure, held, conflict, record, copies, pc, report, cand, users, reloads>>

(***************************************************************************)
(* commitValidDocument for an autosave. Runs between transactions.         *)
(***************************************************************************)
AutoSave ==
    /\ dirty /\ pc \in {"idle", "reported"}
    /\ dirty' = FALSE
    /\ IF Asking
         THEN /\ conflict' = IF conflict.live THEN [conflict EXCEPT !.editor = screen] ELSE conflict
              /\ record' = IF Record /\ conflict.live THEN screen ELSE record
              /\ UNCHANGED <<disk, timer, known, mine, unsure, held>>
         ELSE IF Hold /\ disk # known
           THEN /\ held' = screen /\ timer' = TRUE
                /\ record' = IF Record THEN screen ELSE record
                /\ UNCHANGED <<disk, known, mine, unsure, conflict>>
           ELSE /\ disk' = screen /\ mine' = mine \cup (screen \ known) /\ known' = screen /\ UNCHANGED unsure
                /\ held' = Nothing /\ record' = Nothing
                /\ UNCHANGED <<timer, conflict>>
    /\ UNCHANGED <<screen, copies, copy, pc, report, cand, users, ais, reloads>>

(***************************************************************************)
(* An external version: validate, decide, load, commit                     *)
(***************************************************************************)
Idle == pc' = "idle" /\ UNCHANGED <<report, cand>>

\* noteEditorDocument: the reported screen is newer than the save that was not written.
NoteEditor == held' = IF held = Nothing THEN Nothing ELSE screen
\* A save held after the report is newer than the report.
Editor == IF held = Nothing THEN report ELSE held

\* processObservedCandidate and the validation reply with the current screen
Validate ==
    /\ timer /\ pc = "idle" /\ timer' = FALSE
    /\ IF disk = known /\ held = Nothing /\ ~Asking
         THEN UNCHANGED <<pc, report, cand, held>>
         ELSE pc' = "reported" /\ report' = screen /\ cand' = disk /\ NoteEditor
    /\ UNCHANGED <<screen, dirty, disk, known, mine, unsure, conflict, record, copies, copy, users, ais, reloads>>

Ask ==
    /\ conflict' = [editor |-> Editor, external |-> cand, live |-> TRUE]
    /\ record' = IF Record THEN Editor ELSE record
    /\ held' = Nothing /\ Idle
    /\ UNCHANGED <<disk, known, mine, unsure, copies>>

SaveEditor ==
    /\ disk' = Editor /\ mine' = mine \cup (Editor \ known) /\ known' = Editor /\ UNCHANGED unsure
    /\ held' = Nothing /\ record' = Nothing /\ Idle
    /\ UNCHANGED <<conflict, copies>>

Load ==
    /\ pc' = "loading"
    /\ copies' = IF SilentCopy /\ (mine # {} \/ unsure) /\ cand # known THEN copies \cup {known} ELSE copies
    /\ UNCHANGED <<disk, known, mine, unsure, held, conflict, record, report, cand>>

Decide ==
    /\ pc = "reported"
    /\ IF disk # cand
         THEN Idle /\ UNCHANGED <<disk, known, mine, unsure, held, conflict, record, copies>>
         ELSE IF Asking
           THEN /\ conflict' = [conflict EXCEPT !.external = cand]
                /\ Idle /\ UNCHANGED <<disk, known, mine, unsure, held, record, copies>>
           ELSE IF Editor # known
             THEN IF Editor = cand \/ cand = known THEN SaveEditor ELSE Ask
             ELSE \* old copies are recognised only for a while, so either can happen
                  \/ Stale /\ cand # known /\ ~(mine \subseteq cand) /\ Ask
                  \/ Load
    /\ UNCHANGED <<screen, dirty, timer, copy, users, ais, reloads>>

\* handleWorkspaceLoadMessage
LoadIntoEditor ==
    /\ pc = "loading"
    /\ IF Recheck /\ screen # report
         THEN pc' = "reported" /\ report' = screen /\ NoteEditor /\ UNCHANGED <<screen, dirty>>
         ELSE pc' = "loaded" /\ screen' = cand /\ dirty' = FALSE /\ UNCHANGED <<report, held>>
    /\ UNCHANGED <<disk, timer, known, mine, unsure, conflict, record, copies, copy, cand, users, ais, reloads>>

Commit ==
    /\ pc = "loaded" /\ Idle
    /\ IF disk = cand
         THEN /\ known' = cand /\ mine' = {} /\ unsure' = FALSE /\ held' = Nothing /\ record' = Nothing
              /\ UNCHANGED <<screen, dirty>>
         ELSE \* restoreLiveWorkspace: the agent wrote again meanwhile
              /\ IF KeepAfterLoad /\ screen # cand THEN UNCHANGED <<screen, dirty>>
                                                   ELSE screen' = known /\ dirty' = FALSE
              /\ UNCHANGED <<known, mine, unsure, held, record>>
    /\ UNCHANGED <<disk, timer, conflict, copies, copy, users, ais, reloads>>

(***************************************************************************)
(* The question                                                            *)
(***************************************************************************)
\* resolveConflict. The autosave (300 ms) is done before a person can answer.
Choose(side) ==
    /\ Asking /\ pc = "idle" /\ ~dirty
    /\ IF disk # conflict.external
         THEN timer' = TRUE /\ UNCHANGED <<screen, disk, known, mine, unsure, conflict, record, copies>>
         ELSE LET chosen == IF side = "editor" THEN conflict.editor ELSE conflict.external
                  other == IF side = "editor" THEN conflict.external ELSE conflict.editor
              IN /\ screen' = chosen /\ disk' = chosen /\ known' = chosen
                 /\ mine' = IF side = "editor" THEN mine \cup (chosen \ known) ELSE {}
                 /\ unsure' = (side = "editor" /\ unsure)
                 /\ copies' = copies \cup {other}
                 /\ conflict' = None /\ record' = Nothing /\ UNCHANGED timer
    /\ UNCHANGED <<dirty, held, copy, pc, report, cand, users, ais, reloads>>

\* Close and open the editor. External writes that nobody noticed yet are then simply the program.
Reload ==
    /\ reloads < MaxReloads /\ pc = "idle" /\ ~dirty
    /\ disk = known \/ held # Nothing \/ Asking
    /\ reloads' = reloads + 1
    /\ screen' = disk /\ known' = disk /\ mine' = {} /\ unsure' = (disk # {}) /\ held' = Nothing /\ timer' = FALSE
    /\ conflict' = IF record # Nothing /\ record # disk
                     THEN [editor |-> record, external |-> disk, live |-> FALSE] ELSE None
    /\ record' = IF record = disk THEN Nothing ELSE record
    /\ UNCHANGED <<dirty, disk, copies, copy, pc, report, cand, users, ais>>

Progress == AutoSave \/ Validate \/ Decide \/ LoadIntoEditor \/ Commit
Next == UserEdit \/ AgentRead \/ AgentWrite \/ Progress \/ Choose("editor") \/ Choose("external") \/ Reload
Spec == Init /\ [][Next]_vars /\ WF_vars(Progress)

(***************************************************************************)
(* Properties                                                              *)
(***************************************************************************)
Made == {User(n) : n \in 1..users} \cup {Ai(n) : n \in 1..ais}
Saved(program) == IF program = Nothing THEN {} ELSE program

\* Every edit, by the user or the agent, is on the screen, in main.json or in a backup.
NothingLost ==
    Made \subseteq screen \cup disk \cup UNION copies \cup Saved(record)
                   \cup Saved(conflict.editor) \cup Saved(conflict.external)

\* When nothing is pending and no question is open, the user sees what is on disk.
ScreenMatchesDisk == (pc = "idle" /\ ~timer /\ ~dirty /\ ~Asking) => screen = disk

\* The question needs edits on both sides.
AsksOnlyForBoth == Asking => users > 0 /\ ais > 0

\* A held save is always settled: written, loaded over with a copy, or asked about.
HeldIsSettled == (held # Nothing) ~> (held = Nothing)
=============================================================================
