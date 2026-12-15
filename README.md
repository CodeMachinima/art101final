# Role selection, WebSocket hallway, and space receivers

A black role-selection screen with five icon tiles. Select **The Monster** to enter the monster's first-person Three.js hallway, or select one of the four receiver roles to see that astronaut's first-person view of the monster and Earth at the end of the space walkway.

## Run it

Install the WebSocket server dependency and start the project:

```bash
npm install
npm start
```

Open <http://localhost:8080> in each browser. For other devices on the same network, use the host computer's LAN IP instead of `localhost`. In the hallway and receiver scenes, use **W A S D** to move and click-drag to look around.

The monster page sends its position and look direction to the server, which relays it to all four receiver roles. Each receiver controls one astronaut in the space scene; that role sends its position, look direction, and movement state back over WebSocket. The same role-matched character moves in the hallway and appears in other receiver views. Both scenes share the same starting positions and role colors. The Recorder can hold the left mouse button to record; their viewfinder and camera lights show the recording state, and the monster slows when it looks at the recording phone in the hallway. New clients get the latest poses when they connect. If the server is unavailable, receiver pages show a local monster preview.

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
