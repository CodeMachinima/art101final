# Role selection, WebSocket hallway, and space receivers

A black role-selection screen with five icon tiles. Select **The Monster** to enter the monster's first-person Three.js hallway, or select one of the four receiver roles to see that astronaut's first-person view of the monster and Earth at the end of the space walkway.

## Run it

Install the WebSocket server dependency and start the project:

```bash
npm install
npm start
```

Open <http://localhost:8080> in each browser. For other devices on the same network, use the host computer's LAN IP instead of `localhost`. In the hallway and receiver scenes, use **W A S D** to move and click-drag to look around.

After choosing a role, each player waits in a ready lobby. The Monster is the only required role and the only one that can start; receiver roles are optional. Connected players see their scene-specific black-screen intro, one line every 2.5 seconds; gameplay begins when all connected roles finish the sequence.

The monster page sends its position and look direction to the server, which relays it to connected receiver roles. Each receiver controls one astronaut in the space scene; that role sends its position, look direction, and movement state back over WebSocket. The same role-matched character moves in the hallway and appears in other receiver views. Characters for roles that are not connected are hidden in both scenes. Both scenes share the same starting positions and role colors. The Monster moves at 1 unit/second, while receiver roles move at 1.2 units/second in both scenes. The Recorder can hold the left mouse button to record; after the Monster continuously looks at the recording camera for 10 seconds, it slows to 25% speed and loses 10 HP per second. Looking away or stopping the recording ends the damage and restores the Monster's speed.

The Shooter aims by dragging and fires with **Space** or the on-screen button. The server enforces a five-second reload and chooses each laser type: red (60%, 10 HP), blue (25%, 25 HP), purple (10%, 50 HP), or green (5%, 37 HP). In the hallway, each laser color maps to a different-sized, uncolored spitball: red small, blue medium, green large, and purple extra large. Only confirmed hits reduce the monster's shared 1000 HP; all receiver roles see the health bar, while the Monster POV does not. If health reaches zero, the monster is stopped; if it reaches the exit first, the monster wins. New clients get the latest poses and game state when they connect. If the server is unavailable, receiver pages show a local monster preview.

The Uncontrollable role is the Fighter. Click or hold the left mouse button, then release to punch; the fighter must be within 1.8 scene units of the monster for the hit to count. Each punch has a five-second reload. A click deals 10 HP, while holds of 10, 25, 40, and 60 seconds deal 20, 30, 40, and 50 HP. The matching hallway attacker uses bare hands. Hits blur the Monster's view for 5, 10, 20, or 30 seconds; the 40- and 50-HP hits also shake the camera, and the 50-HP hit adds a white flash and inverts movement for 30 seconds. Receiver characters do not have health. When the Monster is stopped, all screens fade to white and show a role-specific ending one line at a time; the final line remains on screen.

The Talker can press **E** or click **SPEAK** to choose one of five paired lines at random. The space line appears above the Talker with a microphone; its paired hallway line appears above the bare-handed hallway character. Each bubble lasts five seconds and can deal 10 HP once if the Monster aims within a 10-degree cone around its center during that time. The Talker can speak again three seconds after the bubble disappears.

Pose messages use these JSON shapes:

```json
{
  "type": "monster-pose",
  "position": { "x": 0, "z": 6 },
  "yaw": 0,
  "pitch": 0,
  "moving": true
}
```

```json
{
  "type": "player-pose",
  "role": "recorder",
  "position": { "x": 3.35, "z": 10.1 },
  "yaw": 0,
  "pitch": 0,
  "moving": false,
  "recording": true
}
```

The Shooter sends `{ "type": "fire" }`. The server validates the shot against the latest poses, assigns its color and damage, applies the reload, and broadcasts a `shot-fired` event. Receiver clients also receive `game-state` updates; the Monster client receives only the round outcome, not the health value.
