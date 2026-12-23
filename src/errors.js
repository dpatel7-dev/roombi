'use strict';
// What the robot's error numbers mean, which part to light up on the 3D model,
// and what to do about it, one small step at a time.

const FIX = {
  wheelsUp: ['Pick the robot up and set it down on flat floor.', 'Check it isn\'t hanging over an edge, a cable or a thick rug.', 'Press Carry on.'],
  wheel: ['Turn the robot upside down on something soft.', 'Push the wheel in and out. It should spring back.', 'Pull out hair, string or toys around the wheel.', 'Turn the wheel with your finger. It should roll freely.', 'Set the robot on the floor and press Carry on.'],
  brushes: ['Turn the robot upside down.', 'Lift the two tabs on the brush frame and open it.', 'Pull out both brushes.', 'Take off the caps at the ends and pull away the hair.', 'Put the brushes back (each end only fits one way), close the frame, and press Carry on.'],
  cliff: ['Move the robot away from stairs, or off a very dark rug (dark rugs look like a drop to it).', 'Turn it over and wipe the four small windows near the front edge with a dry cloth.', 'Set it down and press Carry on.'],
  bumper: ['Tap the front bumper a few times all the way along. It should click in and spring back.', 'Shake out any crumbs stuck behind it.', 'Press Carry on.'],
  bin: ['Press the bin button at the back and pull the bin out.', 'Empty it and tap the filter clean.', 'Push the bin back in until it clicks.', 'Press Carry on.'],
  vacuum: ['Take the bin out and empty it.', 'Tap the filter on the trash can (don\'t wash it).', 'Look for anything stuck where the bin meets the robot.', 'Click the bin back in and press Carry on.'],
  caster: ['Turn the robot upside down.', 'Pull the small front wheel straight out.', 'Clean off the hair, then push the wheel back in until it clicks.'],
  dock: ['Check the dock is plugged in, on hard flat floor, against a wall.', 'Leave about a big step of empty floor on each side of it, and two in front.', 'Wipe the two metal strips on the dock and under the robot with a dry cloth.', 'Put the robot on the dock by hand. It should beep or light up.'],
  battery: ['Put the robot on the dock and check its light comes on.', 'If it doesn\'t, turn the robot over, take off the battery cover (4 screws), lift the battery out, and put it back.', 'Use only a battery made for your model. If the message stays, the battery is worn out.'],
  hot: ['Let the robot cool down for half an hour, away from sun and heaters.', 'Then put it back on the dock.'],
  restart: ['Take the robot off the dock.', 'Hold its two small buttons (house and target) for about 10 seconds, until it plays a tune.', 'Wait a minute, then try again.'],
  path: ['Carry the robot to open floor.', 'Move chairs, cables and curtains out of its way.', 'Press Carry on.'],
  pad: ['Lift the robot and press the pad firmly back on.', 'Check the water tank is full and the lid is closed.', 'Press Carry on.'],
};

const E = {
  1: ['The left wheel is off the floor', 'wheelL', 'wheelsUp'], 2: ['The big brushes are jammed', 'brushes', 'brushes'], 3: ['The right wheel is off the floor', 'wheelR', 'wheelsUp'],
  4: ['The left wheel is jammed', 'wheelL', 'wheel'], 5: ['The right wheel is jammed', 'wheelR', 'wheel'], 6: ['It\'s at the edge of a drop', 'cliff', 'cliff'],
  7: ['The left wheel has a problem', 'wheelL', 'wheel'], 8: ['The bin has a problem', 'bin', 'bin'], 9: ['The bumper is stuck', 'bumper', 'bumper'], 10: ['The right wheel has a problem', 'wheelR', 'wheel'],
  11: ['The bin has a problem', 'bin', 'bin'], 12: ['The drop sensors are dirty', 'cliff', 'cliff'], 13: ['Both wheels are off the floor', 'wheels', 'wheelsUp'], 14: ['The bin is missing', 'bin', 'bin'],
  15: ['It needs a restart', 'brain', 'restart'], 16: ['Something bumped it before it started', 'bumper', 'bumper'], 17: ['Something is in the way', 'body', 'path'], 18: ['It couldn\'t get onto its dock', 'dock', 'dock'],
  19: ['It couldn\'t leave its dock', 'dock', 'dock'], 20: ['It couldn\'t get onto its dock', 'dock', 'dock'], 21: ['It got lost', 'body', 'path'], 22: ['It got lost', 'body', 'path'], 23: ['The battery has a problem', 'battery', 'battery'],
  24: ['It got lost', 'body', 'path'], 25: ['It needs a restart', 'brain', 'restart'], 26: ['The suction has a problem', 'bin', 'vacuum'], 27: ['The suction has a problem', 'bin', 'vacuum'], 29: ['It wants a software update', 'brain', 'restart'],
  30: ['The suction has a problem', 'bin', 'vacuum'], 31: ['It needs a restart', 'brain', 'restart'], 32: ['Its map has a problem', 'brain', 'restart'], 33: ['Something is in the way', 'body', 'path'], 34: ['It needs a restart', 'brain', 'restart'],
  35: ['It doesn\'t recognise the pad', 'body', 'pad'], 36: ['The bin is full', 'bin', 'bin'], 37: ['The water tank is empty', 'body', 'pad'], 38: ['The suction has a problem', 'bin', 'vacuum'], 39: ['It needs a restart', 'brain', 'restart'],
  40: ['It got lost', 'body', 'path'], 41: ['It took too long', 'body', 'path'], 42: ['It doesn\'t know where it is', 'body', 'path'], 43: ['It got lost', 'body', 'path'], 44: ['The water pump has a problem', 'body', 'pad'], 45: ['The lid is open', 'body', 'pad'],
  46: ['The battery is low', 'battery', 'dock'], 47: ['It needs a restart', 'brain', 'restart'], 48: ['Something is in the way', 'body', 'path'], 52: ['The pad needs attention', 'body', 'pad'], 53: ['It wants a software update', 'brain', 'restart'],
  65: ['A part inside has a problem', 'brain', 'restart'], 66: ['Its memory is full', 'brain', 'restart'], 68: ['A part inside has a problem', 'brain', 'restart'], 74: ['It has done as much as it can in one go', 'body', 'path'], 75: ['It got lost', 'body', 'path'],
  76: ['A part inside has a problem', 'brain', 'restart'], 89: ['It ran for too long', 'body', 'path'],
  101: ['The battery isn\'t connected', 'battery', 'battery'], 102: ['It can\'t charge', 'contacts', 'dock'], 103: ['It can\'t charge', 'contacts', 'dock'], 104: ['No power is coming from the dock', 'contacts', 'dock'], 105: ['Too little power is coming from the dock', 'contacts', 'dock'],
  106: ['The battery is too warm', 'battery', 'hot'], 107: ['The battery is too hot or too cold', 'battery', 'hot'], 108: ['The battery isn\'t answering', 'battery', 'battery'], 109: ['The battery has a problem', 'battery', 'battery'], 110: ['The battery is wearing out', 'battery', 'battery'],
  111: ['The battery isn\'t answering', 'battery', 'battery'], 112: ['It can\'t charge', 'contacts', 'dock'], 114: ['The battery has failed', 'battery', 'battery'], 115: ['The battery failed while charging', 'battery', 'battery'], 116: ['The dock has a problem', 'contacts', 'dock'],
  118: ['The battery isn\'t answering', 'battery', 'battery'], 119: ['Charging took too long', 'battery', 'dock'], 120: ['The battery isn\'t ready yet', 'battery', 'battery'], 122: ['It can\'t charge', 'contacts', 'dock'], 123: ['The battery isn\'t ready yet', 'battery', 'battery'],
  216: ['The dock\'s bag is full', 'dock', 'bin'],
};

/** → { code, title, part, steps } or null when there's nothing wrong */
function explain(code) {
  code = Number(code) || 0;
  if (!code) return null;
  const e = E[code];
  if (!e) return { code, title: `It stopped with error ${code}`, part: 'body', steps: FIX.path.slice(0, 2).concat(FIX.restart) };
  return { code, title: e[0], part: e[1], steps: FIX[e[2]] };
}

module.exports = { explain, codes: Object.keys(E).map(Number) };
