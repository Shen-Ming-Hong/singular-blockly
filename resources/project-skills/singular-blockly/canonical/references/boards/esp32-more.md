# More blocks for board `esp32`

### encoder_pid_compute
value Number. Compute PID myPID Target ? - Compute PID for encoder motor to reach target position or speed
inputs: TARGET (value Number)
fields: PID_VAR = the name set in the setup block; write the same name in extraState.pid
`{"type":"encoder_pid_compute","extraState":{"pid":"myPID"},"fields":{"PID_VAR":"myPID"}}`

### encoder_pid_reset
statement. Reset PID myPID - Reset PID controller state (clear integral accumulation, reset counter), useful when changing direction or restarting control
fields: PID_VAR = the name set in the setup block; write the same name in extraState.pid
`{"type":"encoder_pid_reset","extraState":{"pid":"myPID"},"fields":{"PID_VAR":"myPID"}}`

### encoder_pid_setup
statement. Setup PID Control myPID Motor myEncoder Mode Position Kp 1 Ki 0 Kd 0 - Setup PID control for encoder motor (Position mode: stop at target, Speed mode: maintain target speed)
fields: KD, KI, KP = number from 0 up to 100; MODE = POSITION | SPEED; VAR = the name set in the setup block; write the same name in extraState.encoder
`{"type":"encoder_pid_setup","extraState":{"encoder":"myEncoder","mode":"POSITION"},"fields":{"PID_VAR":"myPID","VAR":"myEncoder","MODE":"POSITION","KP":1,"KI":0,"KD":0}}`

### encoder_read
value Number. Read Encoder myEncoder - Read the current position of the encoder
fields: VAR = the name set in the setup block; write the same name in extraState.encoder
`{"type":"encoder_read","extraState":{"encoder":"myEncoder"},"fields":{"VAR":"myEncoder"}}`

### encoder_reset
statement. Reset Encoder myEncoder - Reset encoder to zero position
fields: VAR = the name set in the setup block; write the same name in extraState.encoder
`{"type":"encoder_reset","extraState":{"encoder":"myEncoder"},"fields":{"VAR":"myEncoder"}}`

### encoder_setup
statement. Setup Encoder Motor myEncoder false Use Hardware Interrupt Pin A GPIO0 (PWM) Pin B GPIO0 (PWM) - Setup encoder motor with pins A and B
fields: PIN_A, PIN_B = 0 | 1 | 2 | 3 | 4 | 5 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 21 | 22 | 23 | 25 | 26 | 27 | 32 | 33 | 34 | 35 | 36 | 39
`{"type":"encoder_setup","extraState":{"useInterrupt":false},"fields":{"VAR":"myEncoder","USE_INTERRUPT":false,"PIN_A":"0","PIN_B":"0"}}`

### esp32_mqtt_connect
statement. MQTT Connect Username Password - Connect to MQTT server
`{"type":"esp32_mqtt_connect","fields":{"USERNAME":"","PASSWORD":""}}`

### esp32_mqtt_get_message
value String. MQTT Latest Message - Get content of most recently received message
`{"type":"esp32_mqtt_get_message"}`

### esp32_mqtt_get_topic
value String. MQTT Latest Topic - Get topic of most recently received message
`{"type":"esp32_mqtt_get_topic"}`

### esp32_mqtt_loop
statement. MQTT Process Messages - Maintain connection and process received messages (place in loop)
`{"type":"esp32_mqtt_loop"}`

### esp32_mqtt_publish
statement. MQTT Publish Topic ? Message ? - Publish message to specified topic
inputs: MESSAGE (value String), TOPIC (value String)
`{"type":"esp32_mqtt_publish","inputs":{"TOPIC":{"shadow":{"type":"text","fields":{"TEXT":"test/topic"}}},"MESSAGE":{"shadow":{"type":"text","fields":{"TEXT":"Hello"}}}}}`

### esp32_mqtt_setup
statement. MQTT Setup Server broker.hivemq.com Port 1883 Client ID esp32client - Configure MQTT server connection parameters
fields: PORT = number from 1 up to 65535
`{"type":"esp32_mqtt_setup","fields":{"SERVER":"broker.hivemq.com","PORT":1883,"CLIENT_ID":"esp32client"}}`

### esp32_mqtt_status
value Boolean. MQTT Connected - Check if connected to MQTT server
`{"type":"esp32_mqtt_status"}`

### esp32_mqtt_subscribe
statement. MQTT Subscribe Topic ? - Subscribe to messages from specified topic
inputs: TOPIC (value String)
`{"type":"esp32_mqtt_subscribe","inputs":{"TOPIC":{"shadow":{"type":"text","fields":{"TEXT":"test/topic"}}}}}`

### esp32_rc_get_joystick
value Number. RC joystick L1 - Read remote joystick value (0-4095), 2048 is center
fields: CHANNEL = 0 | 1 | 2 | 3 | 4 | 5
`{"type":"esp32_rc_get_joystick","fields":{"CHANNEL":"0"}}`

### esp32_rc_get_joystick_mapped
value Number. RC joystick L1 map to ? ~ ? - Read remote joystick and map to specified range
inputs: MAX (value Number), MIN (value Number)
fields: CHANNEL = 0 | 1 | 2 | 3 | 4 | 5
`{"type":"esp32_rc_get_joystick_mapped","fields":{"CHANNEL":"0"},"inputs":{"MIN":{"shadow":{"type":"math_number","fields":{"NUM":-100}}},"MAX":{"shadow":{"type":"math_number","fields":{"NUM":100}}}}}`

### esp32_rc_is_button_pressed
value Boolean. RC button K1 pressed? - Check if remote button is pressed
fields: BUTTON = 0 | 1 | 2 | 3
`{"type":"esp32_rc_is_button_pressed","fields":{"BUTTON":"0"}}`

### esp32_rc_is_connected
value Boolean. RC connected? - Check if data received within 1500ms
`{"type":"esp32_rc_is_connected"}`

### esp32_rc_receiver_init
statement. Initialize RC receiver Pair ID ? Channel 1 - Use the same pair ID (1-255) and channel (1-11) as the CyberBrick transmitter. Wi-Fi/MQTT may change the channel and interrupt RC.
inputs: PAIR_ID (value Number)
fields: CHANNEL = number from 1 up to 11
`{"type":"esp32_rc_receiver_init","fields":{"CHANNEL":1},"inputs":{"PAIR_ID":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### esp32_rc_wait_connection
statement. Wait for pairing up to 30 seconds - Wait for a valid CyberBrick RC signal; continue when the time limit ends.
fields: TIMEOUT = number from 1 up to 60
`{"type":"esp32_rc_wait_connection","fields":{"TIMEOUT":30}}`

### esp32_wifi_connect
statement. WiFi Connect SSID MyWiFi Password - Connect to WiFi network (10 second timeout)
`{"type":"esp32_wifi_connect","fields":{"SSID":"MyWiFi","PASSWORD":""}}`

### esp32_wifi_disconnect
statement. WiFi Disconnect - Disconnect from WiFi
`{"type":"esp32_wifi_disconnect"}`

### esp32_wifi_get_ip
value String. WiFi IP Address - Get current IP address
`{"type":"esp32_wifi_get_ip"}`

### esp32_wifi_get_rssi
value Number. Get WiFi Signal Strength index ? - Get signal strength at specified index (dBm)
inputs: INDEX (value Number)
`{"type":"esp32_wifi_get_rssi","inputs":{"INDEX":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### esp32_wifi_get_ssid
value String. Get WiFi SSID index ? - Get WiFi name at specified index
inputs: INDEX (value Number)
`{"type":"esp32_wifi_get_ssid","inputs":{"INDEX":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### esp32_wifi_scan
value Number. Scan WiFi Networks - Scan and return count of nearby WiFi networks
`{"type":"esp32_wifi_scan"}`

### esp32_wifi_status
value Boolean. WiFi Connected? - Returns WiFi connection status
`{"type":"esp32_wifi_status"}`

### lists_create_with
value Array. create list with ? ? ? - Create a list with any number of items.
inputs: ADD0 (value), ADD1 (value), ADD2 (value)
`{"type":"lists_create_with","extraState":{"itemCount":3}}`

### lists_getIndex
value. in list ? get # ? - Returns the item at the specified position in a list.  #1 is the first item.
inputs: AT (value Number), VALUE (value Array)
fields: MODE = GET | GET_REMOVE | REMOVE; WHERE = FIRST | FROM_END | FROM_START | LAST | RANDOM
`{"type":"lists_getIndex","fields":{"MODE":"GET","WHERE":"FROM_START"},"inputs":{"VALUE":{"block":{"type":"variables_get","fields":{"VAR":{"id":"your-variable-id"}}}}}}`

### lists_getSublist
value Array. in list ? get sub-list from # ? to # ? - Creates a copy of the specified portion of a list.
inputs: AT1 (value Number), AT2 (value Number), LIST (value Array)
fields: WHERE1 = FIRST | FROM_END | FROM_START; WHERE2 = FROM_END | FROM_START | LAST
`{"type":"lists_getSublist","fields":{"WHERE1":"FROM_START","WHERE2":"FROM_START"},"inputs":{"LIST":{"block":{"type":"variables_get","fields":{"VAR":{"id":"your-variable-id"}}}}}}`

### lists_indexOf
value Number. in list ? find first occurrence of item ? - Returns the index of the first/last occurrence of the item in the list. Returns 0 if item is not found.
inputs: FIND (value), VALUE (value Array)
fields: END = FIRST | LAST
`{"type":"lists_indexOf","fields":{"END":"FIRST"},"inputs":{"VALUE":{"block":{"type":"variables_get","fields":{"VAR":{"id":"your-variable-id"}}}}}}`

### lists_isEmpty
value Boolean. ? is empty - Returns true if the list is empty.
inputs: VALUE (value String|Array)
`{"type":"lists_isEmpty"}`

### lists_length
value Number. length of ? - Returns the length of a list.
inputs: VALUE (value String|Array)
`{"type":"lists_length"}`

### lists_repeat
value Array. create list with item ? repeated ? times - Creates a list consisting of the given value repeated the specified number of times.
inputs: ITEM (value), NUM (value Number)
`{"type":"lists_repeat","inputs":{"NUM":{"shadow":{"type":"math_number","fields":{"NUM":5}}}}}`

### lists_reverse
value Array. reverse ? - Reverse a copy of a list.
inputs: LIST (value Array)
`{"type":"lists_reverse"}`

### lists_setIndex
statement. in list ? set # ? as ? - Sets the item at the specified position in a list.  #1 is the first item.
inputs: AT (value Number), LIST (value Array), TO (value)
fields: MODE = INSERT | SET; WHERE = FIRST | FROM_END | FROM_START | LAST | RANDOM
`{"type":"lists_setIndex","fields":{"MODE":"SET","WHERE":"FROM_START"},"inputs":{"LIST":{"block":{"type":"variables_get","fields":{"VAR":{"id":"your-variable-id"}}}}}}`

### lists_sort
value Array. sort numeric ascending ? - Sort a copy of a list.
inputs: LIST (value Array)
fields: DIRECTION = -1 | 1; TYPE = IGNORE_CASE | NUMERIC | TEXT
`{"type":"lists_sort","fields":{"TYPE":"NUMERIC","DIRECTION":"1"}}`

### lists_split
value Array. make list from text ? delimiter ? - Split text into a list of texts, breaking at each delimiter.
inputs: DELIM (value String), INPUT (value String)
fields: MODE = JOIN | SPLIT
`{"type":"lists_split","extraState":{"mode":"SPLIT"},"fields":{"MODE":"SPLIT"},"inputs":{"DELIM":{"shadow":{"type":"text","fields":{"TEXT":","}}}}}`

### logic_null
value. null - Returns null.
`{"type":"logic_null"}`

### math_atan2
value Number. atan2 of X: ? Y: ? - Return the arctangent of point (X, Y) in degrees from -180 to 180.
inputs: X (value Number), Y (value Number)
`{"type":"math_atan2","inputs":{"X":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"Y":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### math_constant
value Number. π - Return one of the common constants: π (3.141…), e (2.718…), φ (1.618…), sqrt(2) (1.414…), sqrt(½) (0.707…), or ∞ (infinity).
fields: CONSTANT = E | GOLDEN_RATIO | INFINITY | PI | SQRT1_2 | SQRT2
`{"type":"math_constant","fields":{"CONSTANT":"PI"}}`

### math_number_property
value Boolean. ? is even - Check if a number is an even, odd, prime, whole, positive, negative, or if it is divisible by certain number. Returns true or false.
inputs: NUMBER_TO_CHECK (value Number)
fields: PROPERTY = DIVISIBLE_BY | EVEN | NEGATIVE | ODD | POSITIVE | PRIME | WHOLE
`{"type":"math_number_property","extraState":"<mutation divisor_input=\"false\"></mutation>","fields":{"PROPERTY":"EVEN"},"inputs":{"NUMBER_TO_CHECK":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### math_on_list
value Number. sum of list ? - Return the sum of all the numbers in the list.
inputs: LIST (value Array)
fields: OP = AVERAGE | MAX | MEDIAN | MIN | MODE | RANDOM | STD_DEV | SUM
`{"type":"math_on_list","extraState":"<mutation op=\"SUM\"></mutation>","fields":{"OP":"SUM"}}`

### math_trig
value Number. sin ? - Return the sine of a degree (not radian).
inputs: NUM (value Number)
fields: OP = ACOS | ASIN | ATAN | COS | SIN | TAN
`{"type":"math_trig","fields":{"OP":"SIN"},"inputs":{"NUM":{"shadow":{"type":"math_number","fields":{"NUM":45}}}}}`

### seven_segment_display
statement. Seven Segment Display Common Cathode Number (0-9): 0 Decimal Point false - Display a number (0-9) on a seven-segment display with optional decimal point.
inputs: NUMBER (value Number)
fields: TYPE = COMMON_ANODE | COMMON_CATHODE
`{"type":"seven_segment_display","fields":{"TYPE":"COMMON_CATHODE","DECIMAL_POINT":false},"inputs":{"NUMBER":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### seven_segment_pins
statement. Set seven segment display pins A: GPIO0 (PWM) B: GPIO0 (PWM) C: GPIO0 (PWM) D: GPIO0 (PWM) E: GPIO0 (PWM) F: GPIO0 (PWM) G: GPIO0 (PWM) DP: GPIO0 (PWM) - Configure pins for each segment (A-G) and decimal point (DP) of the seven-segment display.
fields: PIN_A, PIN_B, PIN_C, PIN_D, PIN_DP, PIN_E, PIN_F, PIN_G = 0 | 1 | 2 | 3 | 4 | 5 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 21 | 22 | 23 | 25 | 26 | 27 | 32 | 33 | 34 | 35 | 36 | 39
`{"type":"seven_segment_pins","fields":{"PIN_A":"0","PIN_B":"0","PIN_C":"0","PIN_D":"0","PIN_E":"0","PIN_F":"0","PIN_G":"0","PIN_DP":"0"}}`

### text_append
statement. to item append text ? - Append some text to variable "item".
inputs: TEXT (value)
`{"type":"text_append","fields":{"VAR":{"id":"your-variable-id"}},"inputs":{"TEXT":{"shadow":{"type":"text"}}}}`

### text_charAt
value String. in text ? get letter # ? - Returns the letter at the specified position.  #1 is the first item.
inputs: AT (value Number), VALUE (value String)
fields: WHERE = FIRST | FROM_END | FROM_START | LAST | RANDOM
`{"type":"text_charAt","extraState":"<mutation at=\"true\"></mutation>","fields":{"WHERE":"FROM_START"},"inputs":{"VALUE":{"block":{"type":"variables_get","fields":{"VAR":{"id":"your-variable-id"}}}}}}`

### text_count
value Number. count ? in ? - Count how many times some text occurs within some other text.
inputs: SUB (value String), TEXT (value String)
`{"type":"text_count","inputs":{"SUB":{"shadow":{"type":"text"}},"TEXT":{"shadow":{"type":"text"}}}}`

### text_getSubstring
value String. in text ? get substring from letter # ? to letter # ? - Returns a specified portion of the text.
inputs: AT1 (value Number), AT2 (value Number), STRING (value String)
fields: WHERE1 = FIRST | FROM_END | FROM_START; WHERE2 = FROM_END | FROM_START | LAST
`{"type":"text_getSubstring","extraState":"<mutation at1=\"true\" at2=\"true\"></mutation>","fields":{"WHERE1":"FROM_START","WHERE2":"FROM_START"},"inputs":{"STRING":{"block":{"type":"variables_get","fields":{"VAR":{"id":"your-variable-id"}}}}}}`

### text_indexOf
value Number. in text ? find first occurrence of text ? - Returns the index of the first/last occurrence of the first text in the second text. Returns 0 if text is not found.
inputs: FIND (value String), VALUE (value String)
fields: END = FIRST | LAST
`{"type":"text_indexOf","fields":{"END":"FIRST"},"inputs":{"VALUE":{"block":{"type":"variables_get","fields":{"VAR":{"id":"your-variable-id"}}}},"FIND":{"shadow":{"type":"text","fields":{"TEXT":"abc"}}}}}`

### text_isEmpty
value Boolean. ? is empty - Returns true if the provided text is empty.
inputs: VALUE (value String|Array)
`{"type":"text_isEmpty","inputs":{"VALUE":{"shadow":{"type":"text","fields":{"TEXT":""}}}}}`

### text_length
value Number. length of ? - Returns the number of letters (including spaces) in the provided text.
inputs: VALUE (value String|Array)
`{"type":"text_length","inputs":{"VALUE":{"shadow":{"type":"text","fields":{"TEXT":"abc"}}}}}`

### text_prompt_ext
value String. prompt for text with message ? - Prompt for user for some text.
inputs: TEXT (value)
fields: TYPE = NUMBER | TEXT
`{"type":"text_prompt_ext","extraState":"<mutation type=\"TEXT\"></mutation>","fields":{"TYPE":"TEXT"},"inputs":{"TEXT":{"shadow":{"type":"text","fields":{"TEXT":"abc"}}}}}`

### text_reverse
value String. reverse ? - Reverses the order of the characters in the text.
inputs: TEXT (value String)
`{"type":"text_reverse","inputs":{"TEXT":{"shadow":{"type":"text"}}}}`

### threshold_function_read
value. Func0 - Get value from the threshold function
fields: FUNC = the name set in the setup block; write the same name in extraState.func
`{"type":"threshold_function_read","extraState":{"func":"Func0"},"fields":{"FUNC":"Func0"}}`

### threshold_function_setup
statement. Func0 at GPIO32 (ADC1_CH4) if > 450 = 1 else 0 - Configure a threshold function. When analog input exceeds threshold, returns first output, otherwise returns second output.
inputs: HIGH_VALUE (value), LOW_VALUE (value), THRESHOLD (value Number)
fields: PIN = 32 | 33 | 34 | 35 | 36 | 39
`{"type":"threshold_function_setup","fields":{"NAME":"Func0","PIN":"32"},"inputs":{"THRESHOLD":{"shadow":{"type":"math_number","fields":{"NUM":450}}},"HIGH_VALUE":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"LOW_VALUE":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`
