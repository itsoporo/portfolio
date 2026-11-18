---
title: GERM, an automated environmental incubator
summary: An incubator that watches and regulates its own microclimate, with firmware on a Raspberry Pi and an ESP32 and a live telemetry screen.
start: 2026-01
role: Embedded firmware and sensor communication
parts: [C++, Python, Raspberry Pi, ESP32, I2C, SPI, KiCad]
# TODO Add next: a photo of the box (set `cover:`), a photo of the board, a clip of the screen running, and what each sensor measures.
---

GERM is an automated incubator. Microcontrollers read the sensors inside the box, regulate the
conditions, and stream what they see to a touchscreen so the microclimate can be watched live.

## What I built

- Wrote embedded C++ firmware on Raspberry Pi and ESP32 to monitor and regulate the incubator's
  microclimate.
- Programmed the I2C and SPI communication between the microcontrollers and the hardware sensors,
  and streamed the readings in real time to a telemetry GUI.
