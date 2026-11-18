---
title: GERM, an autonomous plant grower
summary: A cabinet that grows plants by regulating its own light, misting, and temperature. I write the embedded firmware and sensor communication on a 13-person team in Texas A&M's TURTLE robotics program.
start: 2026-01
role: Embedded firmware and sensor communication
cover: ../../assets/covers/germ-presenting.jpg
coverAlt: Axel presenting GERM's electronics to a class, beside a slide that reads "Drivers and switches, load control" and "Loads, pump, lights, cooling".
gallery:
  - src: ../../assets/covers/germ-poster.png
    alt: The GERM project poster. It covers the problem, the method, and the mechanical, software, electrical, and PCB work, with a CAD model of the cabinet, the electrical schematic, and a screenshot of the control screen.
  - src: ../../assets/covers/germ-presenting-full.jpg
    alt: Axel explaining a slide about GERM's drivers, switches, and loads, standing between the projector screen and a whiteboard.
  - src: ../../assets/covers/germ-presenting-side.jpg
    alt: Axel looking back at the slide while presenting.
parts: [C++, Python, Raspberry Pi, ESP32, I2C, SPI, KiCad]
---

GERM stands for Growth Enhancement and Regulation Module. It is an autonomous plant-growing
cabinet with adjustable lighting, aeroponic misting, and temperature control, built to take the
overwatering, temperature swings, and poor light out of growing a plant, and to run with very
little human attention. Microcontrollers read the sensors inside the cabinet, regulate the
conditions, and stream what they see to a local control screen.

It is a project of TURTLE, the Texas A&M University Robotics Team and Leadership Experience. The
team is 13 people across mechanical, electrical, software, and PCB design. In the photo I am
presenting GERM's electrical layout: the drivers, the switches, and the loads they control. The
poster below is the team's summary of the work so far.

## What I built

- Wrote embedded C++ firmware on Raspberry Pi and ESP32 to monitor and regulate the cabinet's
  microclimate.
- Programmed the I2C and SPI communication between the microcontrollers and the hardware sensors,
  and streamed the readings in real time to a telemetry GUI.
