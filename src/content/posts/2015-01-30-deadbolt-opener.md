---
title: 3D Printed Servo Deadbolt Opener
date: 2015-01-30
# Imported from the Jekyll site: its URL and Atom entry id there.
aliases: [/deadbolt-opener/]
feedId: https://www.jacklew.is/deadbolt-opener
---

![Finished Project](./images/deadbolt-opener/16220687689.jpg)


I wanted to design a part that would allow a common hobby servo to unlock a deadbolt. You could then use RFID or some other means of authentication to open a door.


I used the larger size available at Radio Shack.


![Common Hobby Servo](./images/deadbolt-opener/15784047683.jpg)


To start, I designed this mount in OpenSCAD, to be bolted or double side taped to a door, over the deadbolt:


![Servo mount](./images/deadbolt-opener/16221026167.jpg)


Then I needed a cup to fit over the deadbolt handle. I designed the included screw to fit to secure the arm on the servo, but I ended up not using it.


![Deadbolt Cup](./images/deadbolt-opener/16380957196.jpg)


On the other side, I used OpenSCAD code from Charles Rincheval for the servo spindle teeth, the code of which is available at [https://github.com/hugokernel/OpenSCAD_ServoArms](https://github.com/hugokernel/OpenSCAD_ServoArms). Despite each tooth on the servo being only 0.5 mm in length, the Prusa i3 printer I used was able to print the spindle teeth to be more than strong enough for this purpose. The torque that you can get from them is more than the servo can generate itself.


![Servo Teeth](./images/deadbolt-opener/16406012172.jpg)


Here is a test fit of the cup I made. It took two tries but it fits snugly.


![Printed deadbolt cup](./images/deadbolt-opener/16219276838.jpg)


Here is the servo mounted to the base, the inset screw heads fit great. 


![Servo mount printed](./images/deadbolt-opener/16220689909.jpg)


![Inset screws](./images/deadbolt-opener/15784047953.jpg)


Here is the device, assembled and mounted, in the open position.


![Open position](./images/deadbolt-opener/16220687689.jpg)


Here it is, in the closed position.


![Closed position](./images/deadbolt-opener/16220687979.jpg)


The OpenSCAD files used in this project are available at [https://github.com/rhinoceraptor/arduino-deadbolt-opener](https://github.com/rhinoceraptor/arduino-deadbolt-opener).
