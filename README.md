# Sound Tape Measure (test version)

Two devices measure the distance between them with sound. Each device plays a short chirp, and the page times how long each chirp takes to reach the other device.

Open the page: https://romanf88-arch.github.io/sound-tape-measure/

## How to use it

1. Turn the volume all the way up on both devices.
2. Open the page on the first device, press Start, and allow the microphone.
3. Point the second device's camera at the code on the first device's screen. Then press Join and allow the microphone.
4. Hold the two devices side by side and press Set zero.
5. Move the devices apart. The page shows the distance about once every 1.5 seconds.

## What to know

- This is a test version, and it has not been tested on many devices yet.
- A wall or a person between the devices makes the reading too long, because the page then times sound that bounced off something.
- The sound stays on each device. The two devices send each other only timing numbers, through three public MQTT relays (broker.emqx.io, test.mosquitto.org, and broker.hivemq.com).
- The method is two-way acoustic ranging. It was published in 2007 in the paper "BeepBeep: A High Accuracy Acoustic Ranging System using COTS Mobile Devices."

## Files

- `index.html` is the page.
- `engine.js` is the measuring math.
- `test-engine.js` tests the math on simulated recordings. Run it with `node test-engine.js`.
