# Blocks for board `esp32`

Every legal block for this board. Copy the JSON line, then change only listed fields and inputs.

## arduino

### arduino_analog_read
value:Number. Analog Read Pin GPIO32 (ADC1_CH4) — Read the analog value from the selected pin
fields: PIN = 32 | 33 | 34 | 35 | 36 | 39
`{"type":"arduino_analog_read","fields":{"PIN":"32"}}`

### arduino_analog_write
statement. Analog Write Pin GPIO0 (PWM) Value 0 — Write an analog value (0-4095) to the selected pin
inputs: VALUE (value Number|String)
fields: PIN = 0 | 1 | 2 | 3 | 4 | 5 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 21 | 22 | 23 | 25 | 26 | 27 | 32 | 33
`{"type":"arduino_analog_write","fields":{"PIN":"0"},"inputs":{"VALUE":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### arduino_delay
statement. Delay 1000 milliseconds — Pause the program for the specified number of milliseconds
`{"type":"arduino_delay","fields":{"TIME":1000}}`

### arduino_digital_read
value:Boolean. Digital Read Pin GPIO0 (PWM) — Read the digital input value from the selected pin
fields: PIN = 0 | 1 | 2 | 3 | 4 | 5 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 21 | 22 | 23 | 25 | 26 | 27 | 32 | 33 | 34 | 35 | 36 | 39
`{"type":"arduino_digital_read","fields":{"PIN":"0"}}`

### arduino_digital_write
statement. Digital Write Pin GPIO0 (PWM) Value LOW — Write a digital output value to the selected pin; accepts a boolean, number, or variable
inputs: VALUE (value Boolean|Number|String)
fields: PIN = 0 | 1 | 2 | 3 | 4 | 5 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 21 | 22 | 23 | 25 | 26 | 27 | 32 | 33 | 34 | 35 | 36 | 39
`{"type":"arduino_digital_write","fields":{"PIN":"0"},"inputs":{"VALUE":{"shadow":{"type":"arduino_level","fields":{"LEVEL":"LOW"}}}}}`

### arduino_level
value:Boolean|Number. HIGH — Arduino HIGH (1) or LOW (0) constant
fields: LEVEL = HIGH | LOW
`{"type":"arduino_level","fields":{"LEVEL":"HIGH"}}`

### arduino_pin_mode
statement. set Pin GPIO0 (PWM) Mode INPUT — Set the selected pin to input or output mode
fields: MODE = INPUT | OUTPUT; PIN = 0 | 1 | 2 | 3 | 4 | 5 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 21 | 22 | 23 | 25 | 26 | 27 | 32 | 33 | 34 | 35 | 36 | 39
`{"type":"arduino_pin_mode","fields":{"PIN":"0","MODE":"INPUT"}}`

### arduino_pullup
statement. Enable Internal Pullup Pin GPIO0 (PWM) — Enable Internal Pullup
fields: PIN = 0 | 1 | 2 | 3 | 4 | 5 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 21 | 22 | 23 | 25 | 26 | 27 | 32 | 33
`{"type":"arduino_pullup","fields":{"PIN":"0"}}`

### arduino_setup_loop
root. Setup ? Loop ? — Basic structure of an Arduino program: setup runs once, then loop repeats
inputs: LOOP (statements), SETUP (statements)
`{"type":"arduino_setup_loop"}`

### esp32_pwm_setup
statement. ⚙️ ESP32 PWM Setup Frequency 75000 Hz Resolution 8 bit (0-255) — Set PWM resolution, affects output precision. Note: frequency × 2^resolution ≤ 80,000,000
fields: RESOLUTION = 8 | 10 | 12 | 13 | 14 | 15 | 16
`{"type":"esp32_pwm_setup","fields":{"FREQUENCY":75000,"RESOLUTION":"8"}}`

### seven_segment_display
statement. Seven Segment Display Common Cathode Number (0-9): 0 Decimal Point false — Display a number (0-9) on a seven-segment display with optional decimal point.
inputs: NUMBER (value Number)
fields: TYPE = COMMON_ANODE | COMMON_CATHODE
`{"type":"seven_segment_display","fields":{"TYPE":"COMMON_CATHODE","DECIMAL_POINT":false},"inputs":{"NUMBER":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### seven_segment_pins
statement. Set seven segment display pins A: GPIO0 (PWM) B: GPIO0 (PWM) C: GPIO0 (PWM) D: GPIO0 (PWM) E: GPIO0 (PWM) F: GPIO0 (PWM) G: GPIO0 (PWM) DP: GPIO0 (PWM) — Configure pins for each segment (A-G) and decimal point (DP) of the seven-segment display.
fields: PIN_A, PIN_B, PIN_C, PIN_D, PIN_DP, PIN_E, PIN_F, PIN_G = 0 | 1 | 2 | 3 | 4 | 5 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 21 | 22 | 23 | 25 | 26 | 27 | 32 | 33 | 34 | 35 | 36 | 39
`{"type":"seven_segment_pins","fields":{"PIN_A":"0","PIN_B":"0","PIN_C":"0","PIN_D":"0","PIN_E":"0","PIN_F":"0","PIN_G":"0","PIN_DP":"0"}}`

### threshold_function_read
value. Func0 — Get value from the threshold function
fields: FUNC = Func0
`{"type":"threshold_function_read","extraState":{"func":"Func0"},"fields":{"FUNC":"Func0"}}`

### threshold_function_setup
statement. Func0 at GPIO32 (ADC1_CH4) if > 450 = 1 else 0 — Configure a threshold function. When analog input exceeds threshold, returns first output, otherwise returns second output.
inputs: HIGH_VALUE (value), LOW_VALUE (value), THRESHOLD (value Number)
fields: PIN = 32 | 33 | 34 | 35 | 36 | 39
`{"type":"threshold_function_setup","fields":{"NAME":"Func0","PIN":"32"},"inputs":{"THRESHOLD":{"shadow":{"type":"math_number","fields":{"NUM":450}}},"HIGH_VALUE":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"LOW_VALUE":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

## functions

### arduino_function
root. Create Function myFunction : ?
inputs: STACK (statements)
`{"type":"arduino_function","extraState":{"version":1,"arguments":[],"argumentTypes":[]},"fields":{"NAME":"myFunction"}}`

### arduino_function_call
statement. Call myFunction — Call a custom function
`{"type":"arduino_function_call","extraState":{"version":1,"name":"myFunction","arguments":[],"argumentTypes":[]}}`

## loops

### controls_duration
statement. Repeat for time 1000 milliseconds do ? — Repeat the blocks inside for the specified time
inputs: DO (statements), DURATION (value Number)
`{"type":"controls_duration","inputs":{"DURATION":{"shadow":{"type":"math_number","fields":{"NUM":1000}}}}}`

### controls_for
statement. count with i from ? to ? by ? do ? — Count from the start number to the end number by the specified interval.
inputs: BY (value Number), DO (statements), FROM (value Number), TO (value Number)
`{"type":"controls_for","fields":{"VAR":{"name":"i","type":""}},"inputs":{"FROM":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"TO":{"shadow":{"type":"math_number","fields":{"NUM":10}}},"BY":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### controls_forEach
statement. for each item i in list ? do ? — For each item in a list, set the variable 'i' to the item, and then do some statements.
inputs: DO (statements), LIST (value Array)
`{"type":"controls_forEach","fields":{"VAR":{"name":"i","type":""}}}`

### controls_forever
statement. repeat forever ? — Keep repeating the blocks inside until the program stops.
inputs: DO (statements)
`{"type":"controls_forever"}`

### controls_repeat_ext
statement. repeat ? times do ? — Repeat some statements several times.
inputs: DO (statements), TIMES (value Number)
`{"type":"controls_repeat_ext","inputs":{"TIMES":{"shadow":{"type":"math_number","fields":{"NUM":10}}}}}`

### controls_whileUntil
statement. repeat while ? do ? — While a value is true, then do some statements.
inputs: BOOL (value Boolean), DO (statements)
fields: MODE = UNTIL | WHILE
`{"type":"controls_whileUntil","fields":{"MODE":"WHILE"}}`

### singular_flow_statements
statement. break out of loop — Break out of the loop or continue with the next iteration.
fields: FLOW = BREAK | CONTINUE
`{"type":"singular_flow_statements","fields":{"FLOW":"BREAK"}}`

## logic

### controls_if
statement. if ? then ? — If a value is true, then do some statements.
inputs: DO0 (statements), IF0 (value Boolean)
`{"type":"controls_if"}`

### logic_boolean
value:Boolean. true — Returns either true or false.
fields: BOOL = FALSE | TRUE
`{"type":"logic_boolean","fields":{"BOOL":"TRUE"}}`

### logic_compare
value:Boolean. ? = ? — Return true if both inputs equal each other.
inputs: A (value), B (value)
fields: OP = EQ | GT | GTE | LT | LTE | NEQ
`{"type":"logic_compare","fields":{"OP":"EQ"}}`

### logic_negate
value:Boolean. not ? — Returns true if the input is false. Returns false if the input is true.
inputs: BOOL (value Boolean)
`{"type":"logic_negate"}`

### logic_null
value. null — Returns null.
`{"type":"logic_null"}`

### logic_operation
value:Boolean. ? and ? — Return true if both inputs are true.
inputs: A (value Boolean), B (value Boolean)
fields: OP = AND | OR
`{"type":"logic_operation","fields":{"OP":"AND"}}`

### logic_ternary
value. test ? if true ? if false ? — Check the condition in 'test'. If the condition is true, returns the 'if true' value; otherwise returns the 'if false' value.
inputs: ELSE (value), IF (value Boolean), THEN (value)
`{"type":"logic_ternary"}`

## motors

### encoder_pid_compute
value:Number. Compute PID myPID Target ? — Compute PID for encoder motor to reach target position or speed
inputs: TARGET (value Number)
fields: PID_VAR = myPID
`{"type":"encoder_pid_compute","extraState":{"pid":"myPID"},"fields":{"PID_VAR":"myPID"}}`

### encoder_pid_reset
statement. Reset PID myPID — Reset PID controller state (clear integral accumulation, reset counter), useful when changing direction or restarting control
fields: PID_VAR = myPID
`{"type":"encoder_pid_reset","extraState":{"pid":"myPID"},"fields":{"PID_VAR":"myPID"}}`

### encoder_pid_setup
statement. Setup PID Control myPID Motor myEncoder Mode Position Kp 1 Ki 0 Kd 0 — Setup PID control for encoder motor (Position mode: stop at target, Speed mode: maintain target speed)
fields: MODE = POSITION | SPEED; VAR = myEncoder
`{"type":"encoder_pid_setup","extraState":{"encoder":"myEncoder","mode":"POSITION"},"fields":{"PID_VAR":"myPID","VAR":"myEncoder","MODE":"POSITION","KP":1,"KI":0,"KD":0}}`

### encoder_read
value:Number. Read Encoder myEncoder — Read the current position of the encoder
fields: VAR = myEncoder
`{"type":"encoder_read","extraState":{"encoder":"myEncoder"},"fields":{"VAR":"myEncoder"}}`

### encoder_reset
statement. Reset Encoder myEncoder — Reset encoder to zero position
fields: VAR = myEncoder
`{"type":"encoder_reset","extraState":{"encoder":"myEncoder"},"fields":{"VAR":"myEncoder"}}`

### encoder_setup
statement. Setup Encoder Motor myEncoder false Use Hardware Interrupt Pin A GPIO0 (PWM) Pin B GPIO0 (PWM) — Setup encoder motor with pins A and B
fields: PIN_A, PIN_B = 0 | 1 | 2 | 3 | 4 | 5 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 21 | 22 | 23 | 25 | 26 | 27 | 32 | 33 | 34 | 35 | 36 | 39
`{"type":"encoder_setup","extraState":{"useInterrupt":false},"fields":{"VAR":"myEncoder","USE_INTERRUPT":false,"PIN_A":"0","PIN_B":"0"}}`

### servo_move
statement. Rotate Servo Motor myServo Angle ? — Rotate servo motor to specific angle
inputs: ANGLE (value Number)
fields: VAR = myServo
`{"type":"servo_move","extraState":{"servo":"myServo"},"fields":{"VAR":"myServo"},"inputs":{"ANGLE":{"shadow":{"type":"math_number","fields":{"NUM":90}}}}}`

### servo_setup
statement. Setup Servo Motor myServo Pin GPIO0 (PWM) — Declare servo motor variable and set pin
fields: PIN = 0 | 1 | 2 | 3 | 4 | 5 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 21 | 22 | 23 | 25 | 26 | 27 | 32 | 33
`{"type":"servo_setup","fields":{"VAR":"myServo","PIN":"0"}}`

### servo_stop
statement. Stop Servo Motor myServo — Stop servo motor signal output
fields: VAR = myServo
`{"type":"servo_stop","extraState":{"servo":"myServo"},"fields":{"VAR":"myServo"}}`

## communication

### esp32_mqtt_connect
statement. MQTT Connect Username Password — Connect to MQTT server
`{"type":"esp32_mqtt_connect","fields":{"USERNAME":"","PASSWORD":""}}`

### esp32_mqtt_get_message
value:String. MQTT Latest Message — Get content of most recently received message
`{"type":"esp32_mqtt_get_message"}`

### esp32_mqtt_get_topic
value:String. MQTT Latest Topic — Get topic of most recently received message
`{"type":"esp32_mqtt_get_topic"}`

### esp32_mqtt_loop
statement. MQTT Process Messages — Maintain connection and process received messages (place in loop)
`{"type":"esp32_mqtt_loop"}`

### esp32_mqtt_publish
statement. MQTT Publish Topic ? Message ? — Publish message to specified topic
inputs: MESSAGE (value String), TOPIC (value String)
`{"type":"esp32_mqtt_publish","inputs":{"TOPIC":{"shadow":{"type":"text","fields":{"TEXT":"test/topic"}}},"MESSAGE":{"shadow":{"type":"text","fields":{"TEXT":"Hello"}}}}}`

### esp32_mqtt_setup
statement. MQTT Setup Server broker.hivemq.com Port 1883 Client ID esp32client — Configure MQTT server connection parameters
`{"type":"esp32_mqtt_setup","fields":{"SERVER":"broker.hivemq.com","PORT":1883,"CLIENT_ID":"esp32client"}}`

### esp32_mqtt_status
value:Boolean. MQTT Connected — Check if connected to MQTT server
`{"type":"esp32_mqtt_status"}`

### esp32_mqtt_subscribe
statement. MQTT Subscribe Topic ? — Subscribe to messages from specified topic
inputs: TOPIC (value String)
`{"type":"esp32_mqtt_subscribe","inputs":{"TOPIC":{"shadow":{"type":"text","fields":{"TEXT":"test/topic"}}}}}`

### esp32_wifi_connect
statement. WiFi Connect SSID MyWiFi Password — Connect to WiFi network (10 second timeout)
`{"type":"esp32_wifi_connect","fields":{"SSID":"MyWiFi","PASSWORD":""}}`

### esp32_wifi_disconnect
statement. WiFi Disconnect — Disconnect from WiFi
`{"type":"esp32_wifi_disconnect"}`

### esp32_wifi_get_ip
value:String. WiFi IP Address — Get current IP address
`{"type":"esp32_wifi_get_ip"}`

### esp32_wifi_get_rssi
value:Number. Get WiFi Signal Strength index ? — Get signal strength at specified index (dBm)
inputs: INDEX (value Number)
`{"type":"esp32_wifi_get_rssi","inputs":{"INDEX":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### esp32_wifi_get_ssid
value:String. Get WiFi SSID index ? — Get WiFi name at specified index
inputs: INDEX (value Number)
`{"type":"esp32_wifi_get_ssid","inputs":{"INDEX":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### esp32_wifi_scan
value:Number. Scan WiFi Networks — Scan and return count of nearby WiFi networks
`{"type":"esp32_wifi_scan"}`

### esp32_wifi_status
value:Boolean. WiFi Connected? — Returns WiFi connection status
`{"type":"esp32_wifi_status"}`

## esp32_rc

### esp32_rc_get_joystick
value:Number. RC joystick L1 — Read remote joystick value (0-4095), 2048 is center
fields: CHANNEL = 0 | 1 | 2 | 3 | 4 | 5
`{"type":"esp32_rc_get_joystick","fields":{"CHANNEL":"0"}}`

### esp32_rc_get_joystick_mapped
value:Number. RC joystick L1 map to ? ~ ? — Read remote joystick and map to specified range
inputs: MAX (value Number), MIN (value Number)
fields: CHANNEL = 0 | 1 | 2 | 3 | 4 | 5
`{"type":"esp32_rc_get_joystick_mapped","fields":{"CHANNEL":"0"},"inputs":{"MIN":{"shadow":{"type":"math_number","fields":{"NUM":-100}}},"MAX":{"shadow":{"type":"math_number","fields":{"NUM":100}}}}}`

### esp32_rc_is_button_pressed
value:Boolean. RC button K1 pressed? — Check if remote button is pressed
fields: BUTTON = 0 | 1 | 2 | 3
`{"type":"esp32_rc_is_button_pressed","fields":{"BUTTON":"0"}}`

### esp32_rc_is_connected
value:Boolean. RC connected? — Check if data received within 1500ms
`{"type":"esp32_rc_is_connected"}`

### esp32_rc_receiver_init
statement. Initialize RC receiver Pair ID ? Channel 1 — Use the same pair ID (1–255) and channel (1–11) as the CyberBrick transmitter. Wi-Fi/MQTT may change the channel and interrupt RC.
inputs: PAIR_ID (value Number)
`{"type":"esp32_rc_receiver_init","fields":{"CHANNEL":1},"inputs":{"PAIR_ID":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### esp32_rc_wait_connection
statement. Wait for pairing up to 30 seconds — Wait for a valid CyberBrick RC signal; continue when the time limit ends.
`{"type":"esp32_rc_wait_connection","fields":{"TIMEOUT":30}}`

## vision-sensors

### huskylens_count_arrows
value:Number. HUSKYLENS detected arrows count — Get the count of arrows detected by HUSKYLENS
`{"type":"huskylens_count_arrows"}`

### huskylens_count_blocks
value:Number. HUSKYLENS detected blocks count — Get the count of blocks detected by HUSKYLENS
`{"type":"huskylens_count_blocks"}`

### huskylens_count_blocks_id
value:Number. HUSKYLENS block count with ID ? — Get the count of blocks with specific ID
inputs: ID (value Number)
`{"type":"huskylens_count_blocks_id","inputs":{"ID":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### huskylens_forget
statement. Let HUSKYLENS forget all learned — Clear all learned objects from HUSKYLENS (only for Object Classification mode)
`{"type":"huskylens_forget"}`

### huskylens_get_arrow_info
value:Number. Get arrow ? 's X Origin — Get information of specified arrow (origin, target or ID)
inputs: INDEX (value Number)
fields: INFO_TYPE = ID | xOrigin | xTarget | yOrigin | yTarget
`{"type":"huskylens_get_arrow_info","fields":{"INFO_TYPE":"xOrigin"},"inputs":{"INDEX":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### huskylens_get_block_id
value:Number. get block with ID ? index ? X Center — Get position, size or ID info of a block with specific ID
inputs: ID (value Number), INDEX (value Number)
fields: INFO_TYPE = height | ID | width | xCenter | yCenter
`{"type":"huskylens_get_block_id","fields":{"INFO_TYPE":"xCenter"},"inputs":{"ID":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"INDEX":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### huskylens_get_block_info
value:Number. Get block ? 's X Center — Get information of specified block (position, size or ID)
inputs: INDEX (value Number)
fields: INFO_TYPE = height | ID | width | xCenter | yCenter
`{"type":"huskylens_get_block_info","fields":{"INFO_TYPE":"xCenter"},"inputs":{"INDEX":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### huskylens_init_i2c
statement. Initialize HUSKYLENS (I2C) — Initialize HUSKYLENS smart camera using I2C
`{"type":"huskylens_init_i2c"}`

### huskylens_init_uart
statement. Initialize HUSKYLENS (UART) Connect to HuskyLens TX → GPIO16 (PWM) Connect to HuskyLens RX → GPIO17 (PWM) — Initialize HUSKYLENS smart camera using UART, set RX/TX pins
fields: RX_PIN, TX_PIN = 0 | 1 | 2 | 3 | 4 | 5 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 21 | 22 | 23 | 25 | 26 | 27 | 32 | 33 | 34 | 35 | 36 | 39
`{"type":"huskylens_init_uart","fields":{"RX_PIN":"16","TX_PIN":"17"}}`

### huskylens_is_learned
value:Boolean. HUSKYLENS has learned objects — Check if HUSKYLENS has learned any objects
`{"type":"huskylens_is_learned"}`

### huskylens_learn
statement. Let HUSKYLENS learn ID ? — Let HUSKYLENS learn object with specified ID (only for Object Classification mode)
inputs: ID (value Number)
`{"type":"huskylens_learn","inputs":{"ID":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### huskylens_request
statement. Request HUSKYLENS recognition result — Request latest recognition results from HUSKYLENS
`{"type":"huskylens_request"}`

### huskylens_request_blocks_id
statement. request HUSKYLENS blocks with ID ? — Request only blocks with specific ID for better efficiency
inputs: ID (value Number)
`{"type":"huskylens_request_blocks_id","inputs":{"ID":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### huskylens_set_algorithm
statement. Set HUSKYLENS algorithm to Face Recognition — Set the recognition algorithm used by HUSKYLENS
fields: ALGORITHM = ALGORITHM_COLOR_RECOGNITION | ALGORITHM_FACE_RECOGNITION | ALGORITHM_LINE_TRACKING | ALGORITHM_OBJECT_CLASSIFICATION | ALGORITHM_OBJECT_RECOGNITION | ALGORITHM_OBJECT_TRACKING | ALGORITHM_TAG_RECOGNITION
`{"type":"huskylens_set_algorithm","fields":{"ALGORITHM":"ALGORITHM_FACE_RECOGNITION"}}`

### pixetto_apriltag_detect
value:Boolean. Pixetto Detect AprilTag Tag ID ? — Detect if Pixetto detects an AprilTag with specified ID
inputs: TAG_ID (value Number)
`{"type":"pixetto_apriltag_detect","inputs":{"TAG_ID":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### pixetto_color_detect
value:Boolean. Pixetto Detect Color Color Red — Detect if Pixetto detects an object of specified color
fields: COLOR = BLACK | BLUE | GREEN | ORANGE | PURPLE | RED | WHITE | YELLOW
`{"type":"pixetto_color_detect","fields":{"COLOR":"RED"}}`

### pixetto_face_detect
value:Boolean. Pixetto Detect Face — Detect if Pixetto detects a face
`{"type":"pixetto_face_detect"}`

### pixetto_get_func_id
value:Number. Pixetto Get Function ID — Get the current function ID used by Pixetto (color detection, shape detection, etc.)
`{"type":"pixetto_get_func_id"}`

### pixetto_get_position
value:Number. Pixetto Get Detected Object Coordinate X Coordinate — Get position or size information of detected object by Pixetto
fields: POSITION_TYPE = HEIGHT | WIDTH | X | Y
`{"type":"pixetto_get_position","fields":{"POSITION_TYPE":"X"}}`

### pixetto_get_type_id
value:Number. Pixetto Get Type ID — Get the type ID of detected object by Pixetto (color, shape, etc.)
`{"type":"pixetto_get_type_id"}`

### pixetto_handwritten_digit
value:Boolean. Pixetto Recognize Handwritten Digit Digit ? — Detect if Pixetto recognizes a specified handwritten digit
inputs: DIGIT (value Number)
`{"type":"pixetto_handwritten_digit","inputs":{"DIGIT":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### pixetto_init
statement. Initialize Pixetto Smart Camera RX Pin GPIO0 (PWM) TX Pin GPIO0 (PWM) — Initialize Pixetto smart camera and set UART communication pins
fields: RX_PIN, TX_PIN = 0 | 1 | 2 | 3 | 4 | 5 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 21 | 22 | 23 | 25 | 26 | 27 | 32 | 33 | 34 | 35 | 36 | 39
`{"type":"pixetto_init","fields":{"RX_PIN":"0","TX_PIN":"0"}}`

### pixetto_is_detected
value:Boolean. Pixetto Object Detected — Detect if Pixetto detects any object
`{"type":"pixetto_is_detected"}`

### pixetto_neural_network
value:Boolean. Pixetto Neural Network Recognition Class ID ? — Detect if Pixetto neural network recognizes an object of specified class
inputs: CLASS_ID (value Number)
`{"type":"pixetto_neural_network","inputs":{"CLASS_ID":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### pixetto_road_detect
value:Number. Pixetto Road Detection Information Center X — Get road detection related information from Pixetto
fields: ROAD_INFO = CENTER_X | CENTER_Y | LEFT_X | RIGHT_X
`{"type":"pixetto_road_detect","fields":{"ROAD_INFO":"CENTER_X"}}`

### pixetto_set_mode
statement. Set Pixetto Function Mode Mode Color Detection — Set functional mode of Pixetto smart camera
fields: MODE = APRILTAG_DETECTION | BALL_DETECTION | COLOR_DETECTION | FACE_DETECTION | HANDWRITTEN_DIGIT | NEURAL_NETWORK | ROAD_DETECTION | SHAPE_DETECTION | TEMPLATE_MATCHING
`{"type":"pixetto_set_mode","fields":{"MODE":"COLOR_DETECTION"}}`

### pixetto_shape_detect
value:Boolean. Pixetto Detect Shape Shape Triangle — Detect if Pixetto detects an object of specified shape
fields: SHAPE = CIRCLE | HEXAGON | PENTAGON | RECTANGLE | TRIANGLE
`{"type":"pixetto_shape_detect","fields":{"SHAPE":"TRIANGLE"}}`

## lists

### lists_create_with
value:Array. create list with ? ? ? — Create a list with any number of items.
inputs: ADD0 (value), ADD1 (value), ADD2 (value)
`{"type":"lists_create_with","extraState":{"itemCount":3}}`

### lists_getIndex
value. in list ? get # ? — Returns the item at the specified position in a list.  #1 is the first item.
inputs: AT (value Number), VALUE (value Array)
fields: MODE = GET | GET_REMOVE | REMOVE; WHERE = FIRST | FROM_END | FROM_START | LAST | RANDOM
`{"type":"lists_getIndex","fields":{"MODE":"GET","WHERE":"FROM_START"},"inputs":{"VALUE":{"block":{"type":"variables_get","fields":{"VAR":"list"}}}}}`

### lists_getSublist
value:Array. in list ? get sub-list from # ? to # ? — Creates a copy of the specified portion of a list.
inputs: AT1 (value Number), AT2 (value Number), LIST (value Array)
fields: WHERE1 = FIRST | FROM_END | FROM_START; WHERE2 = FROM_END | FROM_START | LAST
`{"type":"lists_getSublist","fields":{"WHERE1":"FROM_START","WHERE2":"FROM_START"},"inputs":{"LIST":{"block":{"type":"variables_get","fields":{"VAR":"list"}}}}}`

### lists_indexOf
value:Number. in list ? find first occurrence of item ? — Returns the index of the first/last occurrence of the item in the list. Returns 0 if item is not found.
inputs: FIND (value), VALUE (value Array)
fields: END = FIRST | LAST
`{"type":"lists_indexOf","fields":{"END":"FIRST"},"inputs":{"VALUE":{"block":{"type":"variables_get","fields":{"VAR":"list"}}}}}`

### lists_isEmpty
value:Boolean. ? is empty — Returns true if the list is empty.
inputs: VALUE (value String|Array)
`{"type":"lists_isEmpty"}`

### lists_length
value:Number. length of ? — Returns the length of a list.
inputs: VALUE (value String|Array)
`{"type":"lists_length"}`

### lists_repeat
value:Array. create list with item ? repeated ? times — Creates a list consisting of the given value repeated the specified number of times.
inputs: ITEM (value), NUM (value Number)
`{"type":"lists_repeat","inputs":{"NUM":{"shadow":{"type":"math_number","fields":{"NUM":5}}}}}`

### lists_reverse
value:Array. reverse ? — Reverse a copy of a list.
inputs: LIST (value Array)
`{"type":"lists_reverse"}`

### lists_setIndex
statement. in list ? set # ? as ? — Sets the item at the specified position in a list.  #1 is the first item.
inputs: AT (value Number), LIST (value Array), TO (value)
fields: MODE = INSERT | SET; WHERE = FIRST | FROM_END | FROM_START | LAST | RANDOM
`{"type":"lists_setIndex","fields":{"MODE":"SET","WHERE":"FROM_START"},"inputs":{"LIST":{"block":{"type":"variables_get","fields":{"VAR":"list"}}}}}`

### lists_sort
value:Array. sort numeric ascending ? — Sort a copy of a list.
inputs: LIST (value Array)
fields: DIRECTION = -1 | 1; TYPE = IGNORE_CASE | NUMERIC | TEXT
`{"type":"lists_sort","fields":{"TYPE":"NUMERIC","DIRECTION":"1"}}`

### lists_split
value:Array. make list from text ? delimiter ? — Split text into a list of texts, breaking at each delimiter.
inputs: DELIM (value String), INPUT (value String)
fields: MODE = JOIN | SPLIT
`{"type":"lists_split","extraState":{"mode":"SPLIT"},"fields":{"MODE":"SPLIT"},"inputs":{"DELIM":{"shadow":{"type":"text","fields":{"TEXT":","}}}}}`

### math_number
value:Number. 0 — A number.
`{"type":"math_number","fields":{"NUM":0}}`

### text
value:String. “ ” — A letter, word, or line of text.
`{"type":"text","fields":{"TEXT":""}}`

## math

### math_arithmetic
value:Number. ? + ? — Return the sum of the two numbers.
inputs: A (value Number), B (value Number)
fields: OP = ADD | DIVIDE | MINUS | MULTIPLY | POWER
`{"type":"math_arithmetic","fields":{"OP":"ADD"},"inputs":{"A":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"B":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### math_atan2
value:Number. atan2 of X: ? Y: ? — Return the arctangent of point (X, Y) in degrees from -180 to 180.
inputs: X (value Number), Y (value Number)
`{"type":"math_atan2","inputs":{"X":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"Y":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### math_constant
value:Number. π — Return one of the common constants: π (3.141…), e (2.718…), φ (1.618…), sqrt(2) (1.414…), sqrt(½) (0.707…), or ∞ (infinity).
fields: CONSTANT = E | GOLDEN_RATIO | INFINITY | PI | SQRT1_2 | SQRT2
`{"type":"math_constant","fields":{"CONSTANT":"PI"}}`

### math_constrain
value:Number. constrain ? low ? high ? — Constrain a number to be between the specified limits (inclusive).
inputs: HIGH (value Number), LOW (value Number), VALUE (value Number)
`{"type":"math_constrain","inputs":{"VALUE":{"shadow":{"type":"math_number","fields":{"NUM":50}}},"LOW":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"HIGH":{"shadow":{"type":"math_number","fields":{"NUM":100}}}}}`

### math_map
value:Number. map ? (? , ? → ? , ?) — Re-maps a number from one range to another. For example, map(value, 0, 1023, 0, 255) will scale an analog input to 8-bit PWM output.
inputs: FROM_HIGH (value Number), FROM_LOW (value Number), TO_HIGH (value Number), TO_LOW (value Number), VALUE (value Number)
`{"type":"math_map","inputs":{"VALUE":{"shadow":{"type":"math_number","fields":{"NUM":512}}},"FROM_LOW":{"shadow":{"type":"math_number","fields":{"NUM":0}}},"FROM_HIGH":{"shadow":{"type":"math_number","fields":{"NUM":1023}}},"TO_LOW":{"shadow":{"type":"math_number","fields":{"NUM":0}}},"TO_HIGH":{"shadow":{"type":"math_number","fields":{"NUM":255}}}}}`

### math_modulo
value:Number. remainder of ? ÷ ? — Return the remainder from dividing the two numbers.
inputs: DIVIDEND (value Number), DIVISOR (value Number)
`{"type":"math_modulo","inputs":{"DIVIDEND":{"shadow":{"type":"math_number","fields":{"NUM":64}}},"DIVISOR":{"shadow":{"type":"math_number","fields":{"NUM":10}}}}}`

### math_number_property
value:Boolean. ? is even — Check if a number is an even, odd, prime, whole, positive, negative, or if it is divisible by certain number. Returns true or false.
inputs: NUMBER_TO_CHECK (value Number)
fields: PROPERTY = DIVISIBLE_BY | EVEN | NEGATIVE | ODD | POSITIVE | PRIME | WHOLE
`{"type":"math_number_property","extraState":"<mutation divisor_input=\"false\"></mutation>","fields":{"PROPERTY":"EVEN"},"inputs":{"NUMBER_TO_CHECK":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### math_on_list
value:Number. sum of list ? — Return the sum of all the numbers in the list.
inputs: LIST (value Array)
fields: OP = AVERAGE | MAX | MEDIAN | MIN | MODE | RANDOM | STD_DEV | SUM
`{"type":"math_on_list","extraState":"<mutation op=\"SUM\"></mutation>","fields":{"OP":"SUM"}}`

### math_random_float
value:Number. random fraction — Return a random fraction between 0.0 (inclusive) and 1.0 (exclusive).
`{"type":"math_random_float"}`

### math_random_int
value:Number. random integer from ? to ? — Return a random integer between the two specified limits, inclusive.
inputs: FROM (value Number), TO (value Number)
`{"type":"math_random_int","inputs":{"FROM":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"TO":{"shadow":{"type":"math_number","fields":{"NUM":100}}}}}`

### math_round
value:Number. round ? — Round a number up or down.
inputs: NUM (value Number)
fields: OP = ROUND | ROUNDDOWN | ROUNDUP
`{"type":"math_round","fields":{"OP":"ROUND"},"inputs":{"NUM":{"shadow":{"type":"math_number","fields":{"NUM":3.1}}}}}`

### math_single
value:Number. square root ? — Return the square root of a number.
inputs: NUM (value Number)
fields: OP = ABS | EXP | LN | LOG10 | NEG | POW10 | ROOT
`{"type":"math_single","fields":{"OP":"ROOT"},"inputs":{"NUM":{"shadow":{"type":"math_number","fields":{"NUM":9}}}}}`

### math_trig
value:Number. sin ? — Return the sine of a degree (not radian).
inputs: NUM (value Number)
fields: OP = ACOS | ASIN | ATAN | COS | SIN | TAN
`{"type":"math_trig","fields":{"OP":"SIN"},"inputs":{"NUM":{"shadow":{"type":"math_number","fields":{"NUM":45}}}}}`

## text

### text_append
statement. to item append text ? — Append some text to variable "item".
inputs: TEXT (value)
`{"type":"text_append","fields":{"VAR":{"name":"item","type":""}},"inputs":{"TEXT":{"shadow":{"type":"text"}}}}`

### text_charAt
value:String. in text ? get letter # ? — Returns the letter at the specified position.  #1 is the first item.
inputs: AT (value Number), VALUE (value String)
fields: WHERE = FIRST | FROM_END | FROM_START | LAST | RANDOM
`{"type":"text_charAt","extraState":"<mutation at=\"true\"></mutation>","fields":{"WHERE":"FROM_START"},"inputs":{"VALUE":{"block":{"type":"variables_get","fields":{"VAR":"text"}}}}}`

### text_count
value:Number. count ? in ? — Count how many times some text occurs within some other text.
inputs: SUB (value String), TEXT (value String)
`{"type":"text_count","inputs":{"SUB":{"shadow":{"type":"text"}},"TEXT":{"shadow":{"type":"text"}}}}`

### text_getSubstring
value:String. in text ? get substring from letter # ? to letter # ? — Returns a specified portion of the text.
inputs: AT1 (value Number), AT2 (value Number), STRING (value String)
fields: WHERE1 = FIRST | FROM_END | FROM_START; WHERE2 = FROM_END | FROM_START | LAST
`{"type":"text_getSubstring","extraState":"<mutation at1=\"true\" at2=\"true\"></mutation>","fields":{"WHERE1":"FROM_START","WHERE2":"FROM_START"},"inputs":{"STRING":{"block":{"type":"variables_get","fields":{"VAR":"text"}}}}}`

### text_indexOf
value:Number. in text ? find first occurrence of text ? — Returns the index of the first/last occurrence of the first text in the second text. Returns 0 if text is not found.
inputs: FIND (value String), VALUE (value String)
fields: END = FIRST | LAST
`{"type":"text_indexOf","fields":{"END":"FIRST"},"inputs":{"VALUE":{"block":{"type":"variables_get","fields":{"VAR":"text"}}},"FIND":{"shadow":{"type":"text","fields":{"TEXT":"abc"}}}}}`

### text_isEmpty
value:Boolean. ? is empty — Returns true if the provided text is empty.
inputs: VALUE (value String|Array)
`{"type":"text_isEmpty","inputs":{"VALUE":{"shadow":{"type":"text","fields":{"TEXT":""}}}}}`

### text_join
value:String. create text with ? ? — Create a piece of text by joining together any number of items.
inputs: ADD0 (value), ADD1 (value)
`{"type":"text_join","extraState":{"itemCount":2}}`

### text_length
value:Number. length of ? — Returns the number of letters (including spaces) in the provided text.
inputs: VALUE (value String|Array)
`{"type":"text_length","inputs":{"VALUE":{"shadow":{"type":"text","fields":{"TEXT":"abc"}}}}}`

### text_print
statement. print ? true newline — Show text in the serial monitor
inputs: TEXT (value)
`{"type":"text_print","fields":{"NEW_LINE":true},"inputs":{"TEXT":{"shadow":{"type":"text","fields":{"TEXT":"abc"}}}}}`

### text_prompt_ext
value:String. prompt for text with message ? — Prompt for user for some text.
inputs: TEXT (value)
fields: TYPE = NUMBER | TEXT
`{"type":"text_prompt_ext","extraState":"<mutation type=\"TEXT\"></mutation>","fields":{"TYPE":"TEXT"},"inputs":{"TEXT":{"shadow":{"type":"text","fields":{"TEXT":"abc"}}}}}`

### text_reverse
value:String. reverse ? — Reverses the order of the characters in the text.
inputs: TEXT (value String)
`{"type":"text_reverse","inputs":{"TEXT":{"shadow":{"type":"text"}}}}`

### text_to_number
value:Number. Text to Number ? Integer — Convert text to number (invalid input returns 0)
inputs: TEXT (value String)
fields: TYPE = FLOAT | INT
`{"type":"text_to_number","fields":{"TYPE":"INT"},"inputs":{"TEXT":{"shadow":{"type":"text","fields":{"TEXT":"123"}}}}}`

### to_string
value:String. To String ? — Convert number or boolean to string
inputs: VALUE (value Number|Boolean)
`{"type":"to_string","inputs":{"VALUE":{"shadow":{"type":"math_number","fields":{"NUM":123}}}}}`

## sensors

### ultrasonic_read
value:Number. Read Ultrasonic Distance (cm) — Read distance measured by ultrasonic sensor in centimeters.
`{"type":"ultrasonic_read"}`

### ultrasonic_sensor
statement. Ultrasonic Sensor Trig Pin GPIO0 (PWM) Echo Pin GPIO0 (PWM) Use Hardware Interrupt false — Configure ultrasonic sensor with Trig and Echo pins. Optional hardware interrupt for better accuracy.
fields: ECHO_PIN, TRIG_PIN = 0 | 1 | 2 | 3 | 4 | 5 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 21 | 22 | 23 | 25 | 26 | 27 | 32 | 33 | 34 | 35 | 36 | 39
`{"type":"ultrasonic_sensor","fields":{"TRIG_PIN":"0","ECHO_PIN":"0","USE_INTERRUPT":false}}`

### ultrasonic_trigger
statement. Trigger ultrasonic measurement — Send a trigger pulse to the ultrasonic sensor. Use it in interrupt mode to start a measurement manually.
`{"type":"ultrasonic_trigger"}`

## cyberbrick_core

### variables_get
value. item — Returns the value of this variable.
`{"type":"variables_get","fields":{"VAR":{"name":"item","type":""}}}`

## variables

### variables_set
statement. set item to ? — Sets this variable to be equal to the input.
inputs: VALUE (value)
`{"type":"variables_set","fields":{"VAR":{"name":"item","type":""}}}`
