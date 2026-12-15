export const playerRoles = Object.freeze({
  recorder: Object.freeze({
    name: "The Recorder",
    color: 0x55aadd,
    x: 3.35,
    z: 10.1,
  }),
  uncontrollable: Object.freeze({
    name: "The Uncontrollable",
    color: 0xd5b64e,
    x: 1.12,
    z: 9.5,
  }),
  shooter: Object.freeze({
    name: "The Shooter",
    color: 0xd46b7d,
    x: -1.12,
    z: 9.5,
  }),
  talker: Object.freeze({
    name: "The Talker",
    color: 0x56a878,
    x: -3.35,
    z: 10.1,
  }),
});

export const talkerLines = Object.freeze([
  Object.freeze({
    space: "I will not let the people hurt you.",
    hallway: "The people are counting on us. You won't get past.",
  }),
  Object.freeze({
    space: "Let's stop him, guys!",
    hallway: "Look at this challenger!",
  }),
  Object.freeze({
    space: "Do not touch Earth.",
    hallway: "Stay away from Earth!",
  }),
  Object.freeze({
    space: "We got this, guys!",
    hallway: "You won't get past us.",
  }),
  Object.freeze({
    space: "We must protect the people.",
    hallway: "You can't get past us.",
  }),
]);
