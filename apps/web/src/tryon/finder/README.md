# The face finder

`face_landmarker.task` is Google's [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker)
(float16, version 1). It holds three models, all under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0)
according to their model cards: BlazeFace (short range), Face Mesh V2 and Blendshape V2.

It runs on the phone, and so does the program that reads it, `@mediapipe/tasks-vision`. **That package stays at 0.10.21.** The
1.x versions send usage logs to Google, and a try-on promises that nothing leaves the phone.
