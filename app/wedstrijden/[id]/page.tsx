"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import AskAvailability from "@/components/AskAvailability";
import LineupWarning from "@/components/LineupWarning";
import Pairs from "@/components/Pairs";
import ScoreBadge from "@/components/ScoreBadge";
import { useIsAdmin } from "@/lib/useIsAdmin";

type Player = {
  id: string;
  name: string;
  is_reserve: boolean;
  is_active: boolean;
};
type Match = {
  opponent: string | null;
  match_date: string;
  is_home: boolean;
  location: string | null;
  score_for: number | null;
  score_against: number | null;
};
type Role = "none" | "starter" | "reserve";
type Score = { w501: string; won: string; lost: string };
type Highlight = {
  id: string;
  player_id: string;
  kind: "180" | "finish";
  value: number | null;
};

export default function WedstrijdPage() {
  return (
    <Suspense fallback={<p className="p-4">Laden...</p>}>
      <WedstrijdDetail />
    </Suspense>
  );
}

function WedstrijdDetail() {
  const { id } = useParams<{ id: string }>();
  const supabase = createClient();
  const isAdmin = useIsAdmin();
  const [match, setMatch] = useState<Match | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [available, setAvailable] = useState<Record<string, boolean>>({});
  const [maybe, setMaybe] = useState<Record<string, boolean>>({});
  const [lineup, setLineup] = useState<Record<string, Role>>({});
  const [scoreFor, setScoreFor] = useState("");
  const [scoreAgainst, setScoreAgainst] = useState("");
  const [editOpponent, setEditOpponent] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editIsHome, setEditIsHome] = useState(true);
  const [editLocation, setEditLocation] = useState("");
  const [editTentative, setEditTentative] = useState(false);
  // Wedstrijd verzetten
  const [moveDate, setMoveDate] = useState("");
  const [moveTentative, setMoveTentative] = useState(false);
  const [moveClearAnswers, setMoveClearAnswers] = useState(true);
  const [moveClearLineup, setMoveClearLineup] = useState(true);
  const [moved, setMoved] = useState<{
    oldDate: string;
    newDate: string;
    tentative: boolean;
    cleared: boolean;
  } | null>(null);
  const [tentative, setTentative] = useState(false);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [tab, setTab] = useState<
    "overzicht" | "kan" | "opstelling" | "uitslag" | "bewerken" | null
  >(null);
  const [savedScores, setSavedScores] = useState(false);
  const [scores, setScores] = useState<Record<string, Score>>({});
  // De geloote volgorde voor de 501: eerst een voorstel, dat de beheerder bewaart of wist.
  const [orderDraft, setOrderDraft] = useState<string[]>([]);
  const [only501, setOnly501] = useState<Record<string, boolean>>({});
  const [positions, setPositions] = useState<Record<string, number>>({});
  const [hlPlayer, setHlPlayer] = useState("");
  const [hlKind, setHlKind] = useState<"180" | "finish">("180");
  const [hlValue, setHlValue] = useState("");
  const [error, setError] = useState("");
  const [upcoming, setUpcoming] = useState(false);

  async function load() {
    const [m, p, a, l] = await Promise.all([
      supabase
        .from("matches")
        .select(
          "opponent, match_date, is_home, location, score_for, score_against, status",
        )
        .eq("id", id)
        .single(),
      supabase
        .from("players")
        .select("id, name, is_reserve, is_active")
        .order("is_reserve")
        .order("name"),
      supabase
        .from("availability")
        .select("player_id, is_available")
        .eq("match_id", id),
      supabase
        .from("lineup")
        .select("player_id, is_starter")
        .eq("match_id", id),
    ]);

    if (m.error || p.error || a.error || l.error) {
      setError("Gegevens laden mislukt.");
      return;
    }
    setMatch(m.data);
    setUpcoming(
      m.data.status === "planned" &&
        m.data.match_date >= new Date().toISOString().slice(0, 10),
    );
    setScoreFor(m.data.score_for?.toString() ?? "");
    setScoreAgainst(m.data.score_against?.toString() ?? "");
    setEditOpponent(m.data.opponent ?? "");
    setEditDate(m.data.match_date);
    setEditIsHome(m.data.is_home);
    setEditLocation(m.data.location ?? "");
    // "Datum mogelijk" apart ophalen: bestaat het veld nog niet (SQL niet gedraaid), dan blijft dit uit.
    supabase
      .from("matches")
      .select("date_tentative")
      .eq("id", id)
      .single()
      .then(({ data, error }) => {
        if (error) return;
        setTentative(data.date_tentative === true);
        setEditTentative(data.date_tentative === true);
      });
    // Spelers die het team hebben verlaten blijven alleen zichtbaar als ze bij deze wedstrijd horen.
    const linked = new Set([
      ...(a.data ?? []).map((r) => r.player_id),
      ...(l.data ?? []).map((r) => r.player_id),
    ]);
    setPlayers(
      (p.data ?? []).filter((pl) => pl.is_active || linked.has(pl.id)),
    );
    setAvailable(
      Object.fromEntries(
        (a.data ?? []).map((r) => [r.player_id, r.is_available]),
      ),
    );
    // "Nog niet zeker" apart ophalen: bestaat het veld nog niet (SQL niet bijgewerkt), dan blijft dit leeg.
    supabase
      .from("availability")
      .select("player_id, is_maybe")
      .eq("match_id", id)
      .then(({ data }) =>
        setMaybe(
          Object.fromEntries(
            (data ?? [])
              .filter((r) => r.is_maybe)
              .map((r) => [r.player_id, true]),
          ),
        ),
      );
    setLineup(
      Object.fromEntries(
        (l.data ?? []).map((r) => [
          r.player_id,
          r.is_starter ? "starter" : "reserve",
        ]),
      ),
    );
    // Legs en gemiddelde apart ophalen: bestaan de velden nog niet (SQL niet gedraaid), dan blijft dit leeg.
    supabase
      .from("lineup")
      .select("player_id, won_501, legs_won, legs_lost")
      .eq("match_id", id)
      .then(({ data, error }) => {
        if (error) return;
        setScores(
          Object.fromEntries(
            (data ?? []).map((r) => [
              r.player_id,
              {
                w501:
                  r.won_501 === true
                    ? "won"
                    : r.won_501 === false
                      ? "lost"
                      : "",
                won: r.legs_won?.toString() ?? "",
                lost: r.legs_lost?.toString() ?? "",
              },
            ]),
          ),
        );
      });
    // Wie alleen de 501 speelt, apart ophalen: bestaat het veld nog niet (SQL niet gedraaid), dan blijft dit leeg.
    supabase
      .from("players")
      .select("id, only_501")
      .then(({ data, error }) => {
        if (error) return;
        setOnly501(
          Object.fromEntries(
            (data ?? []).filter((r) => r.only_501).map((r) => [r.id, true]),
          ),
        );
      });
    // De bewaarde volgorde apart ophalen: bestaat het veld nog niet (SQL niet gedraaid), dan blijft dit leeg.
    supabase
      .from("lineup")
      .select("player_id, position")
      .eq("match_id", id)
      .then(({ data, error }) => {
        if (error) return;
        setPositions(
          Object.fromEntries(
            (data ?? [])
              .filter((r) => r.position !== null)
              .map((r) => [r.player_id, r.position as number]),
          ),
        );
      });
    // 180's en finishes apart ophalen: bestaat de tabel nog niet (SQL niet gedraaid), dan blijft dit leeg.
    supabase
      .from("highlights")
      .select("id, player_id, kind, value")
      .eq("match_id", id)
      .order("created_at")
      .then(({ data }) => setHighlights((data as Highlight[] | null) ?? []));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function setAvailability(playerId: string, isAvailable: boolean) {
    setError("");
    // Een handmatige keuze haalt ook "nog niet zeker" weg. Bestaat dat veld nog niet, dan zonder.
    let { error } = await supabase.from("availability").upsert({
      match_id: id,
      player_id: playerId,
      is_available: isAvailable,
      is_maybe: false,
    });
    if (error) {
      ({ error } = await supabase.from("availability").upsert({
        match_id: id,
        player_id: playerId,
        is_available: isAvailable,
      }));
    }

    if (error) {
      setError("Beschikbaarheid opslaan mislukt.");
      return;
    }
    setAvailable((prev) => ({ ...prev, [playerId]: isAvailable }));
    setMaybe((prev) => ({ ...prev, [playerId]: false }));
  }

  const longDate = (iso: string) =>
    new Date(iso).toLocaleDateString("nl-NL", { dateStyle: "full" });

  // Verzet de wedstrijd naar een nieuwe datum. Op wens gaan de antwoorden en de opstelling weg,
  // omdat die voor de oude datum golden.
  async function moveMatch(e: React.FormEvent) {
    e.preventDefault();
    if (!match || !moveDate) return;
    const wipes = [
      moveClearAnswers && "alle antwoorden",
      moveClearLineup && "de opstelling en de koppels",
    ].filter(Boolean);
    if (
      !confirm(
        `De wedstrijd verzetten naar ${longDate(moveDate)}${
          wipes.length > 0 ? ` en ${wipes.join(" en ")} wissen` : ""
        }?`,
      )
    ) {
      return;
    }
    setError("");
    const oldDate = match.match_date;

    const res = await supabase
      .from("matches")
      .update({ match_date: moveDate })
      .eq("id", id);
    if (res.error) {
      setError("Verzetten mislukt.");
      return;
    }
    // "Mogelijk" bewaren; bestaat het veld nog niet (SQL niet gedraaid), dan alleen een melding als het nodig was.
    const flag = await supabase
      .from("matches")
      .update({ date_tentative: moveTentative })
      .eq("id", id);
    if (flag.error && moveTentative) {
      setError(
        "De wedstrijd is verzet, maar 'mogelijk' kon niet worden bewaard. Is supabase/datum_mogelijk.sql al gedraaid in Supabase?",
      );
    }
    if (moveClearAnswers) {
      const del = await supabase
        .from("availability")
        .delete()
        .eq("match_id", id);
      if (del.error) {
        setError("De wedstrijd is verzet, maar de antwoorden wissen mislukte.");
        return;
      }
      setAvailable({});
      setMaybe({});
    }
    if (moveClearLineup) {
      const del = await supabase.from("lineup").delete().eq("match_id", id);
      if (del.error) {
        setError("De wedstrijd is verzet, maar de opstelling wissen mislukte.");
        return;
      }
      // De koppels horen bij de opstelling; bestaat de tabel niet, dan is er niets te wissen.
      await supabase.from("pairs").delete().eq("match_id", id);
      setLineup({});
      setPositions({});
      setOrderDraft([]);
    }

    setMatch((prev) => (prev ? { ...prev, match_date: moveDate } : prev));
    setEditDate(moveDate);
    setTentative(flag.error ? false : moveTentative);
    setEditTentative(flag.error ? false : moveTentative);
    setMoved({
      oldDate,
      newDate: moveDate,
      tentative: moveTentative,
      cleared: moveClearAnswers,
    });
    setMoveDate("");
    setMoveTentative(false);
  }

  // Het bericht voor de groep over de verzetting.
  function shareMoved() {
    if (!match || !moved) return;
    const lines = [
      `🎯 *Wedstrijd tegen ${match.opponent || "onbekende tegenstander"} is verzet*`,
      `📅 Nieuwe datum: ${longDate(moved.newDate)}${
        moved.tentative ? " (datum nog niet zeker)" : ""
      }`,
      `(Het was ${longDate(moved.oldDate)}.)`,
      "",
    ];
    if (moved.cleared) {
      lines.push(
        "Je eerdere antwoord geldt niet meer. Geef opnieuw door of je kunt, via je persoonlijke link.",
        "",
      );
    }
    lines.push("Darten met je Hart ❤️", window.location.origin);
    window.open(
      `https://wa.me/?text=${encodeURIComponent(lines.join("\n"))}`,
      "_blank",
      "noopener",
    );
  }

  async function saveMatch(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    const update = {
      opponent: editOpponent.trim(),
      match_date: editDate,
      is_home: editIsHome,
      location: editLocation.trim() || null,
    };

    const { error } = await supabase
      .from("matches")
      .update(update)
      .eq("id", id);

    if (error) {
      setError("Wedstrijd opslaan mislukt.");
      return;
    }
    setMatch((prev) => (prev ? { ...prev, ...update } : prev));

    if (editTentative !== tentative) {
      const flag = await supabase
        .from("matches")
        .update({ date_tentative: editTentative })
        .eq("id", id);
      if (flag.error) {
        setError(
          "De wedstrijd is opgeslagen, maar 'mogelijk' kon niet worden bewaard. Is supabase/datum_mogelijk.sql al gedraaid in Supabase?",
        );
        return;
      }
      setTentative(editTentative);
    }
  }

  async function saveResult(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    const filled = [scoreFor, scoreAgainst].filter((v) => v !== "").length;
    if (filled === 1) {
      setError("Vul beide scores in, of laat beide leeg.");
      return;
    }
    const both = filled === 2;
    const update = {
      score_for: both ? Number(scoreFor) : null,
      score_against: both ? Number(scoreAgainst) : null,
      ...(both && { status: "played" }),
    };

    const { error } = await supabase
      .from("matches")
      .update(update)
      .eq("id", id);

    if (error) {
      setError("Uitslag opslaan mislukt.");
      return;
    }
    setMatch((prev) => (prev ? { ...prev, ...update } : prev));
  }

  async function setRole(playerId: string, role: Role) {
    setError("");
    const { error } =
      role === "none"
        ? await supabase
            .from("lineup")
            .delete()
            .eq("match_id", id)
            .eq("player_id", playerId)
        : await supabase.from("lineup").upsert({
            match_id: id,
            player_id: playerId,
            is_starter: role === "starter",
          });

    if (error) {
      setError("Opstelling opslaan mislukt.");
      return;
    }
    setLineup((prev) => ({ ...prev, [playerId]: role }));
  }

  async function addHighlight(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!hlPlayer) {
      setError("Kies eerst een speler.");
      return;
    }
    const value = hlKind === "finish" ? Number(hlValue) : null;
    if (hlKind === "finish" && !(value && value >= 100 && value <= 170)) {
      setError("Een hoge finish ligt tussen 100 en 170.");
      return;
    }
    const { data, error } = await supabase
      .from("highlights")
      .insert({ match_id: id, player_id: hlPlayer, kind: hlKind, value })
      .select("id, player_id, kind, value")
      .single();
    if (error || !data) {
      setError(
        "Opslaan mislukt. Is supabase/hoogtepunten.sql al gedraaid in Supabase?",
      );
      return;
    }
    setHighlights((prev) => [...prev, data as Highlight]);
    setHlValue("");
  }

  async function removeHighlight(highlightId: string) {
    setError("");
    const { error } = await supabase
      .from("highlights")
      .delete()
      .eq("id", highlightId);
    if (error) {
      setError("Verwijderen mislukt.");
      return;
    }
    setHighlights((prev) => prev.filter((h) => h.id !== highlightId));
  }

  // De opstelling als bericht voor de groepsapp. De koppels worden pas later bepaald.
  function shareLineup() {
    if (!match) return;
    const date = new Date(match.match_date).toLocaleDateString("nl-NL", {
      dateStyle: "full",
    });
    const lines = [
      `🎯 *Opstelling tegen ${match.opponent || "onbekende tegenstander"}*`,
      `📅 ${date}${tentative ? " (datum nog niet zeker)" : ""} · ${match.is_home ? "Thuiswedstrijd" : "Uitwedstrijd"}${
        match.location ? ` · ${match.location}` : ""
      }`,
      "",
    ];
    if (starters.length > 0)
      lines.push(
        `*Basis${Object.keys(positions).length > 0 ? " (volgorde 501)" : ""}:* ${starters.map((p) => p.name).join(", ")}`,
      );
    if (reserves.length > 0)
      lines.push(`*Reserve:* ${reserves.map((p) => p.name).join(", ")}`);
    lines.push("", "Darten met je Hart ❤️", window.location.origin);
    window.open(
      `https://wa.me/?text=${encodeURIComponent(lines.join("\n"))}`,
      "_blank",
      "noopener",
    );
  }

  // Haalt iedereen uit de opstelling van deze wedstrijd. Wat spelers hebben doorgegeven blijft staan.
  async function clearLineup() {
    if (!confirm("De hele opstelling van deze wedstrijd wissen?")) return;
    setError("");
    const { error } = await supabase.from("lineup").delete().eq("match_id", id);
    if (error) {
      setError("Opstelling wissen mislukt.");
      return;
    }
    setLineup({});
    setOrderDraft([]);
    setPositions({});
  }

  // Stelt de opstelling samen uit wie kan: 4 in de basis en 1 reserve.
  // Wie tot nu toe het minst in de basis stond, gaat voor.
  async function suggestLineup() {
    setError("");
    const can = players.filter((p) => p.is_active && available[p.id] === true);
    if (can.length === 0) {
      setError("Niemand heeft doorgegeven dat hij of zij kan.");
      return;
    }
    if (
      Object.keys(lineup).length > 0 &&
      !window.confirm("De huidige opstelling wordt vervangen. Doorgaan?")
    ) {
      return;
    }

    const today = new Date().toISOString().slice(0, 10);
    const { data, error: startsError } = await supabase
      .from("lineup")
      .select("player_id, matches(match_date, status)")
      .eq("is_starter", true)
      .neq("match_id", id)
      .returns<
        {
          player_id: string;
          matches: { match_date: string; status: string } | null;
        }[]
      >();
    if (startsError) {
      setError("Opstelling samenstellen mislukt.");
      return;
    }
    const starts: Record<string, number> = {};
    for (const l of data ?? []) {
      if (
        l.matches &&
        (l.matches.status === "played" || l.matches.match_date <= today)
      ) {
        starts[l.player_id] = (starts[l.player_id] ?? 0) + 1;
      }
    }

    const chosen = [...can]
      .sort(
        (a, b) =>
          (starts[a.id] ?? 0) - (starts[b.id] ?? 0) ||
          a.name.localeCompare(b.name),
      )
      .slice(0, 6);
    const rows = chosen.map((p, i) => ({
      match_id: id,
      player_id: p.id,
      is_starter: i < 4,
    }));

    const del = await supabase.from("lineup").delete().eq("match_id", id);
    const ins = del.error ? del : await supabase.from("lineup").insert(rows);
    if (ins.error) {
      setError("Opstelling opslaan mislukt.");
      return;
    }
    setLineup(
      Object.fromEntries(
        rows.map((r) => [r.player_id, r.is_starter ? "starter" : "reserve"]),
      ),
    );
  }

  const nameOf = (playerId: string) =>
    players.find((p) => p.id === playerId)?.name ?? "Onbekend";
  // Eerst wie er speelde, daarna de rest.
  const hlCandidates = [
    ...players.filter((p) => lineup[p.id]),
    ...players.filter((p) => !lineup[p.id] && p.is_active),
  ];

  async function saveScores(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const num = (v: string) => (v.trim() === "" ? null : Number(v));
    for (const p of [...starters, ...reserves]) {
      const sc = scores[p.id] ?? { w501: "", won: "", lost: "" };
      const { error } = await supabase
        .from("lineup")
        .update({
          won_501: sc.w501 === "" ? null : sc.w501 === "won",
          legs_won: num(sc.won),
          legs_lost: num(sc.lost),
        })
        .eq("match_id", id)
        .eq("player_id", p.id);
      if (error) {
        setError(
          "Opslaan mislukt. Is supabase/speler_scores.sql al gedraaid in Supabase?",
        );
        return;
      }
    }
    setSavedScores(true);
  }

  // Wat iemand bij deze wedstrijd haalde, voor onder de naam.
  function scoreText(playerId: string) {
    const sc = scores[playerId];
    if (!sc) return "";
    return [
      sc.w501 === "won"
        ? "501 gewonnen"
        : sc.w501 === "lost"
          ? "501 verloren"
          : "",
    ]
      .filter(Boolean)
      .join(" · ");
  }

  // Loot een volgorde voor de 501 van de spelers in de basis. Nog niet bewaard.
  function drawOrder() {
    const ids = starters.map((p) => p.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    setOrderDraft(ids);
  }

  // Bewaart de geloote volgorde bij de opstelling.
  async function saveOrder() {
    setError("");
    for (const [i, playerId] of orderDraft.entries()) {
      const { error } = await supabase
        .from("lineup")
        .update({ position: i + 1 })
        .eq("match_id", id)
        .eq("player_id", playerId);
      if (error) {
        setError(
          "Opslaan mislukt. Is supabase/volgorde.sql al gedraaid in Supabase?",
        );
        return;
      }
    }
    setPositions(Object.fromEntries(orderDraft.map((pid, i) => [pid, i + 1])));
    setOrderDraft([]);
  }

  // Wist de bewaarde volgorde.
  async function clearOrder() {
    if (!confirm("De bewaarde volgorde wissen?")) return;
    setError("");
    const { error } = await supabase
      .from("lineup")
      .update({ position: null })
      .eq("match_id", id);
    if (error) {
      setError("Wissen mislukt.");
      return;
    }
    setPositions({});
  }

  type Tab = "overzicht" | "kan" | "opstelling" | "uitslag" | "bewerken";
  const tabList: { id: Tab; label: string }[] = [
    { id: "overzicht", label: "Overzicht" },
    ...(upcoming ? [{ id: "kan" as Tab, label: "Wie kan?" }] : []),
    { id: "opstelling", label: "Opstelling" },
    { id: "uitslag", label: "Uitslag" },
    { id: "bewerken", label: "Bewerken" },
  ];
  // Beheerders zien tabbladen; bezoekers zien alleen het overzicht.
  const active: Tab = tab ?? (upcoming ? "kan" : "overzicht");
  const show = (t: Tab) => (isAdmin ? active === t : t === "overzicht");

  // Voor de koppels: eerst wie er speelde, daarna de rest van het team.
  const pairPlayers = [
    ...players.filter((p) => lineup[p.id]),
    ...players.filter((p) => !lineup[p.id] && p.is_active),
  ];
  // Met een bewaarde volgorde staan de spelers in de basis in die volgorde.
  const starters = players
    .filter((p) => lineup[p.id] === "starter")
    .sort((a, b) => (positions[a.id] ?? 99) - (positions[b.id] ?? 99));
  const reserves = players.filter((p) => lineup[p.id] === "reserve");

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-4">
      <Link href="/wedstrijden" className="text-sm text-green-700">
        ← Wedstrijden
      </Link>
      <div>
        <h1 className="text-2xl font-bold">{match?.opponent || "Wedstrijd"}</h1>
        {match && (
          <p className="text-sm text-green-900/60">
            {new Date(match.match_date).toLocaleDateString("nl-NL", {
              dateStyle: "full",
            })}
            {tentative && (
              <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">
                mogelijk
              </span>
            )}
            {" · "}
            <span className="font-semibold">
              {match.is_home ? "Thuiswedstrijd" : "Uitwedstrijd"}
            </span>
            {match.location && ` · ${match.location}`}
          </p>
        )}
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      {isAdmin && (
        <div className="-mx-4 flex gap-1 overflow-x-auto border-b px-4">
          {tabList.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold ${
                active === t.id
                  ? "border-green-700 text-green-700"
                  : "border-transparent text-green-900/60"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {isAdmin && upcoming && (
        <LineupWarning
          players={players}
          roles={lineup}
          available={available}
          maybe={maybe}
          onRemove={(id) => setRole(id, "none")}
        />
      )}

      {show("kan") && (
        <>
          {isAdmin && upcoming && match && (
            <AskAvailability
              matchId={id}
              tentative={tentative}
              onAnswered={(playerId, answer) => {
                setAvailable((prev) => {
                  const next = { ...prev };
                  if (answer === "open") delete next[playerId];
                  else next[playerId] = answer === "yes";
                  return next;
                });
                setMaybe((prev) => ({
                  ...prev,
                  [playerId]: answer === "maybe",
                }));
              }}
              opponent={match.opponent}
              matchDate={match.match_date}
              isHome={match.is_home}
              players={players}
              available={available}
              maybe={maybe}
            />
          )}
        </>
      )}

      {show("overzicht") && (
        <>
          {match &&
            match.score_for !== null &&
            match.score_against !== null && (
              <div className="flex items-center gap-3">
                <span className="font-semibold">Uitslag</span>
                <ScoreBadge
                  scoreFor={match.score_for}
                  scoreAgainst={match.score_against}
                />
                <span className="text-sm text-green-900/60">
                  wij - {match.opponent || "tegenstander"}
                </span>
              </div>
            )}
        </>
      )}

      {show("opstelling") && (
        <>
          {isAdmin && upcoming && (
            <section className="space-y-2 rounded border bg-white p-3">
              <h2 className="font-semibold">Opstelling voorstellen</h2>
              <p className="text-sm text-green-900/70">
                Maakt een opstelling van wie kan: 4 in de basis en 1 reserve, en
                een 2e reserve als er genoeg mensen kunnen. Wie tot nu toe het
                minst in de basis stond, gaat voor. Je kunt het daarna zelf
                aanpassen.
              </p>
              <button
                onClick={suggestLineup}
                className="rounded bg-green-700 px-4 py-2 font-semibold text-white"
              >
                Stel opstelling voor
              </button>
              {Object.keys(lineup).length > 0 && (
                <button
                  onClick={clearLineup}
                  className="ml-2 rounded border border-red-300 px-4 py-2 font-semibold text-red-700"
                >
                  Opstelling wissen
                </button>
              )}
            </section>
          )}
        </>
      )}

      {(show("overzicht") || show("opstelling")) && (
        <>
          {starters.length + reserves.length === 0 ? (
            <p className="text-green-900/70">
              De opstelling is nog niet bepaald.
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <h2 className="mb-1 font-semibold">Opstelling</h2>
                <ul className="space-y-1">
                  {starters.map((p) => (
                    <li key={p.id} className="rounded bg-green-100 px-2 py-1">
                      {positions[p.id] ? `${positions[p.id]}. ` : ""}
                      {p.name}
                      {only501[p.id] && (
                        <span className="ml-2 text-xs text-green-900/60">
                          alleen 501
                        </span>
                      )}
                      {scoreText(p.id) && (
                        <span className="block text-xs text-green-900/70">
                          {scoreText(p.id)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
              {reserves.length > 0 && (
                <div>
                  <h2 className="mb-1 font-semibold">Reserve</h2>
                  <ul className="space-y-1">
                    {reserves.map((p) => (
                      <li key={p.id} className="rounded border px-2 py-1">
                        {p.name}
                        {scoreText(p.id) && (
                          <span className="block text-xs text-green-900/70">
                            {scoreText(p.id)}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {show("overzicht") && (
        <Pairs
          matchId={id}
          players={pairPlayers}
          reserveIds={reserves.map((p) => p.id)}
          only501Ids={Object.keys(only501)}
        />
      )}

      {isAdmin &&
        (show("overzicht") || show("opstelling")) &&
        starters.length + reserves.length > 0 && (
          <button
            onClick={shareLineup}
            className="w-full rounded bg-green-700 px-4 py-2 font-semibold text-white"
          >
            Deel opstelling via WhatsApp
          </button>
        )}

      {show("opstelling") && isAdmin && (
        <Pairs
          matchId={id}
          players={pairPlayers}
          starterIds={starters.map((p) => p.id)}
          reserveIds={reserves.map((p) => p.id)}
          only501Ids={Object.keys(only501)}
          editable
        />
      )}

      {show("uitslag") && (
        <>
          {isAdmin && (
            <form
              onSubmit={saveResult}
              className="space-y-2 rounded border bg-white p-3"
            >
              <h2 className="font-semibold">Uitslag invullen</h2>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  aria-label="Onze score"
                  placeholder="Wij"
                  value={scoreFor}
                  onChange={(e) => setScoreFor(e.target.value)}
                  className="w-20 rounded border border-green-300 p-2 text-gray-900"
                />
                <span>-</span>
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  aria-label="Score tegenstander"
                  placeholder="Zij"
                  value={scoreAgainst}
                  onChange={(e) => setScoreAgainst(e.target.value)}
                  className="w-20 rounded border border-green-300 p-2 text-gray-900"
                />
                <button
                  type="submit"
                  className="rounded bg-green-700 px-4 py-2 font-semibold text-white"
                >
                  Opslaan
                </button>
              </div>
            </form>
          )}
        </>
      )}

      {show("uitslag") && isAdmin && (
        <Pairs
          matchId={id}
          players={pairPlayers}
          starterIds={starters.map((p) => p.id)}
          reserveIds={reserves.map((p) => p.id)}
          only501Ids={Object.keys(only501)}
          editable
        />
      )}

      {show("uitslag") && (
        <>
          {isAdmin && starters.length + reserves.length > 0 && (
            <details className="rounded border bg-white p-2">
              <summary className="cursor-pointer font-semibold text-green-700">
                Scores per speler invullen
              </summary>
              <form onSubmit={saveScores} className="mt-2 space-y-2">
                <p className="text-sm text-green-900/70">
                  Of iemand zijn 501 won, en hoeveel legs hij won en verloor
                  (optioneel).
                </p>
                {[...starters, ...reserves].map((p) => {
                  const sc = scores[p.id] ?? { w501: "", won: "", lost: "" };
                  const set = (patch: Partial<Score>) => {
                    setSavedScores(false);
                    setScores((prev) => ({
                      ...prev,
                      [p.id]: { ...sc, ...patch },
                    }));
                  };
                  const field =
                    "w-16 rounded border border-green-300 p-2 text-gray-900";
                  return (
                    <div
                      key={p.id}
                      className="flex flex-wrap items-center gap-2"
                    >
                      <span className="w-full truncate font-semibold">
                        {p.name}
                      </span>
                      <select
                        aria-label={`${p.name} 501`}
                        value={sc.w501}
                        onChange={(e) => set({ w501: e.target.value })}
                        className="rounded border border-green-300 p-2 text-gray-900"
                      >
                        <option value="">501: nog niet ingevuld</option>
                        <option value="won">501 gewonnen</option>
                        <option value="lost">501 verloren</option>
                      </select>
                      <input
                        type="number"
                        min={0}
                        inputMode="numeric"
                        aria-label={`${p.name} legs gewonnen`}
                        placeholder="Won"
                        value={sc.won}
                        onChange={(e) => set({ won: e.target.value })}
                        className={field}
                      />
                      <input
                        type="number"
                        min={0}
                        inputMode="numeric"
                        aria-label={`${p.name} legs verloren`}
                        placeholder="Verl."
                        value={sc.lost}
                        onChange={(e) => set({ lost: e.target.value })}
                        className={field}
                      />
                    </div>
                  );
                })}
                <button
                  type="submit"
                  className="rounded bg-green-700 px-4 py-2 font-semibold text-white"
                >
                  Opslaan
                </button>
                {savedScores && (
                  <span className="ml-2 text-sm text-green-700">
                    Opgeslagen
                  </span>
                )}
              </form>
            </details>
          )}
        </>
      )}

      {show("opstelling") && (
        <>
          {isAdmin && starters.length > 1 && (
            <section className="space-y-2 rounded border bg-white p-3">
              <h2 className="font-semibold">Volgorde voor de 501</h2>
              {orderDraft.length > 0 ? (
                <div className="space-y-2 rounded border border-amber-300 bg-amber-50 p-3">
                  <h3 className="font-semibold text-amber-900">
                    Geloot, nog niet bewaard
                  </h3>
                  <ol className="list-inside list-decimal space-y-1 text-lg font-semibold">
                    {orderDraft.map((pid) => (
                      <li key={pid}>
                        {players.find((p) => p.id === pid)?.name ?? "Onbekend"}
                      </li>
                    ))}
                  </ol>
                  {Object.keys(positions).length > 0 && (
                    <p className="text-sm text-amber-900">
                      Bewaren vervangt de volgorde die er nu staat.
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={saveOrder}
                      className="rounded bg-green-700 px-4 py-2 font-semibold text-white"
                    >
                      Bewaar volgorde
                    </button>
                    <button
                      onClick={() => setOrderDraft([])}
                      className="rounded border border-red-300 px-4 py-2 font-semibold text-red-700"
                    >
                      Wis loting
                    </button>
                    <button
                      onClick={drawOrder}
                      className="rounded border border-green-300 px-4 py-2 font-semibold text-green-900"
                    >
                      Opnieuw loten
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {Object.keys(positions).length > 0 && (
                    <p className="text-sm text-green-900/70">
                      Bewaard: {starters.map((p) => p.name).join(" → ")}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={drawOrder}
                      className="rounded bg-green-700 px-4 py-2 font-semibold text-white"
                    >
                      Loot de volgorde
                    </button>
                    {Object.keys(positions).length > 0 && (
                      <button
                        onClick={clearOrder}
                        className="rounded border border-red-300 px-4 py-2 font-semibold text-red-700"
                      >
                        Wis bewaarde volgorde
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {(isAdmin ? active === "uitslag" : highlights.length > 0) && (
        <section className="space-y-2 rounded border bg-white p-3">
          <h2 className="font-semibold">180&apos;s en hoge finishes</h2>
          {highlights.length === 0 && (
            <p className="text-sm text-green-900/60">Nog niets ingevuld.</p>
          )}
          <ul className="space-y-1">
            {highlights.map((h) => (
              <li
                key={h.id}
                className="flex items-center justify-between gap-2 rounded bg-green-50 px-2 py-1"
              >
                <span>
                  <span className="font-semibold">{nameOf(h.player_id)}</span>
                  {" · "}
                  {h.kind === "180" ? "180" : `finish ${h.value}`}
                </span>
                {isAdmin && (
                  <button
                    onClick={() => removeHighlight(h.id)}
                    aria-label="Verwijderen"
                    className="px-2 text-red-600"
                  >
                    ×
                  </button>
                )}
              </li>
            ))}
          </ul>
          {isAdmin && (
            <form onSubmit={addHighlight} className="flex flex-wrap gap-2">
              <select
                value={hlPlayer}
                onChange={(e) => setHlPlayer(e.target.value)}
                aria-label="Speler"
                className="rounded border border-green-300 p-2 text-gray-900"
              >
                <option value="">Speler...</option>
                {hlCandidates.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                value={hlKind}
                onChange={(e) => setHlKind(e.target.value as "180" | "finish")}
                aria-label="Soort"
                className="rounded border border-green-300 p-2 text-gray-900"
              >
                <option value="180">180</option>
                <option value="finish">Hoge finish</option>
              </select>
              {hlKind === "finish" && (
                <input
                  type="number"
                  min={100}
                  max={170}
                  inputMode="numeric"
                  aria-label="Finish"
                  placeholder="100-170"
                  value={hlValue}
                  onChange={(e) => setHlValue(e.target.value)}
                  className="w-24 rounded border border-green-300 p-2 text-gray-900"
                />
              )}
              <button
                type="submit"
                className="rounded bg-green-700 px-4 py-2 font-semibold text-white"
              >
                Toevoegen
              </button>
            </form>
          )}
        </section>
      )}

      {show("bewerken") && (
        <>
          {isAdmin && (
            <section className="space-y-3 rounded border bg-white p-3">
              <h2 className="font-semibold">Wedstrijd verzetten</h2>
              {moved && (
                <div className="space-y-2 rounded border border-green-300 bg-green-50 p-3">
                  <p className="text-sm font-semibold text-green-900">
                    Verzet naar {longDate(moved.newDate)}
                    {moved.tentative ? " (mogelijk)" : ""}.
                  </p>
                  <button
                    onClick={shareMoved}
                    className="w-full rounded bg-green-700 px-4 py-2 font-semibold text-white"
                  >
                    Meld de verzetting in de groep
                  </button>
                  {moved.cleared && (
                    <p className="text-sm text-green-900/70">
                      Vraag daarna opnieuw wie er kan: ga naar Wie kan? en kies
                      Persoonlijke links per speler, Iedereen.
                    </p>
                  )}
                </div>
              )}
              <form onSubmit={moveMatch} className="space-y-2">
                <input
                  type="date"
                  value={moveDate}
                  onChange={(e) => setMoveDate(e.target.value)}
                  required
                  aria-label="Nieuwe datum"
                  className="w-full rounded border border-green-300 p-2 text-gray-900"
                />
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={moveTentative}
                    onChange={(e) => setMoveTentative(e.target.checked)}
                  />
                  Datum is nog niet zeker (mogelijk)
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={moveClearAnswers}
                    onChange={(e) => setMoveClearAnswers(e.target.checked)}
                  />
                  Antwoorden wissen: iedereen opnieuw vragen
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={moveClearLineup}
                    onChange={(e) => setMoveClearLineup(e.target.checked)}
                  />
                  Opstelling en koppels wissen
                </label>
                <button
                  type="submit"
                  className="rounded bg-green-700 px-4 py-2 font-semibold text-white"
                >
                  Verzet wedstrijd
                </button>
              </form>
            </section>
          )}

          {isAdmin && (
            <details open className="rounded border bg-white p-2">
              <summary className="cursor-pointer font-semibold text-green-700">
                Wedstrijd bewerken
              </summary>
              <form onSubmit={saveMatch} className="mt-2 space-y-3">
                <input
                  type="text"
                  placeholder="Tegenstander"
                  value={editOpponent}
                  onChange={(e) => setEditOpponent(e.target.value)}
                  required
                  className="w-full rounded border border-green-300 p-2 text-gray-900"
                />
                <input
                  type="date"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  required
                  className="w-full rounded border border-green-300 p-2 text-gray-900"
                />
                <select
                  value={editIsHome ? "home" : "away"}
                  onChange={(e) => setEditIsHome(e.target.value === "home")}
                  className="w-full rounded border border-green-300 p-2 text-gray-900"
                >
                  <option value="home">Thuiswedstrijd</option>
                  <option value="away">Uitwedstrijd</option>
                </select>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={editTentative}
                    onChange={(e) => setEditTentative(e.target.checked)}
                  />
                  Datum is nog niet zeker (mogelijk)
                </label>
                <input
                  type="text"
                  placeholder="Locatie (optioneel)"
                  value={editLocation}
                  onChange={(e) => setEditLocation(e.target.value)}
                  className="w-full rounded border border-green-300 p-2 text-gray-900"
                />
                <button
                  type="submit"
                  className="rounded bg-green-700 px-4 py-2 font-semibold text-white"
                >
                  Opslaan
                </button>
              </form>
            </details>
          )}
        </>
      )}

      {show("opstelling") && (
        <>
          {isAdmin && (
            <details className="rounded border bg-white p-2">
              <summary className="cursor-pointer font-semibold text-green-700">
                Opstelling aanpassen
              </summary>
              <ul className="mt-2 space-y-2">
                {players.map((p) => {
                  const isAvailable = available[p.id] ?? false;
                  return (
                    <li
                      key={p.id}
                      className="flex items-center justify-between gap-2 rounded border bg-white p-2"
                    >
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={isAvailable}
                          disabled={!isAdmin}
                          onChange={(e) =>
                            setAvailability(p.id, e.target.checked)
                          }
                        />
                        {p.name}
                        {!p.is_active && (
                          <span className="text-xs text-green-900/60">
                            (niet meer in team)
                          </span>
                        )}
                        {p.is_reserve && (
                          <span className="text-xs text-green-900/60">
                            (reserve)
                          </span>
                        )}
                      </label>
                      <select
                        value={lineup[p.id] ?? "none"}
                        disabled={!isAdmin}
                        onChange={(e) => setRole(p.id, e.target.value as Role)}
                        className="rounded border border-green-300 p-1 text-gray-900"
                      >
                        <option value="none">Niet opgesteld</option>
                        <option value="starter">Basis</option>
                        <option value="reserve">Reserve</option>
                      </select>
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
        </>
      )}
    </main>
  );
}
