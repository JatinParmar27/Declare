import { FinalTable, Gate, Lobby, RoundEnd, Table } from "./screens.tsx";
import { useRoom } from "./useRoom.ts";

export function App() {
  const room = useRoom();
  if (room.view && room.step === "final" && room.view.phase === "match_end") {
    return <FinalTable view={room.view} isHost={room.isHost} onAgain={room.again} onLeave={room.leave} />;
  }
  if (room.view && room.view.phase !== "playing") {
    return (
      <RoundEnd
        view={room.view}
        step={room.step === "board" ? "board" : "reveal"}
        onBoard={room.showBoard}
        onContinue={room.continueMatch}
        isHost={room.isHost}
      />
    );
  }
  if (room.view) {
    return (
      <Table
        view={room.view}
        code={room.code}
        // notice={room.notice ?? room.error}
        offline={room.offline}
        onPlay={room.play}
        onDeclare={room.declare}
      />
    );
  }
  if (room.lobby) {
    return (
      <Lobby
        code={room.lobby.code}
        youId={room.lobby.youId}
        hostId={room.lobby.hostId}
        players={room.lobby.players}
        addresses={room.lobby.addresses}
        roundLimit={room.lobby.roundLimit}
        error={room.error}
        onDeal={room.deal}
        onRounds={room.setRounds}
        onRemove={room.remove}
        onBack={room.leave}
      />
    );
  }
  return <Gate error={room.error} onHost={room.host} onJoin={room.join} />;
}
