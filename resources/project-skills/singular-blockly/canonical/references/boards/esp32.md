# Blocks for board `esp32`

Copy the JSON line of a block, then change only the listed fields and inputs.

### math_number
value Number. 0 - A number.
fields: NUM = number
`{"type":"math_number","fields":{"NUM":0}}`

### text
value String. " " - A letter, word, or line of text.
`{"type":"text","fields":{"TEXT":""}}`

### variables_get
value. item - Returns the value of this variable.
`{"type":"variables_get","fields":{"VAR":{"id":"your-variable-id"}}}`

### arduino_analog_read
value Number. Analog Read Pin GPIO32 (ADC1_CH4) - Read the analog value from the selected pin
fields: PIN = 32 | 33 | 34 | 35 | 36 | 39
`{"type":"arduino_analog_read","fields":{"PIN":"32"}}`

### arduino_analog_write
statement. Analog Write Pin GPIO0 (PWM) Value 0 - Write an analog value (0-4095) to the selected pin
inputs: VALUE (value Number|String)
fields: PIN = 0 | 1 | 2 | 3 | 4 | 5 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 21 | 22 | 23 | 25 | 26 | 27 | 32 | 33
`{"type":"arduino_analog_write","fields":{"PIN":"0"},"inputs":{"VALUE":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### arduino_delay
statement. Delay 1000 milliseconds - Pause the program for the specified number of milliseconds
fields: TIME = number from 0
`{"type":"arduino_delay","fields":{"TIME":1000}}`

### arduino_digital_read
value Boolean. Digital Read Pin GPIO0 (PWM) - Read the digital input value from the selected pin
fields: PIN = 0 | 1 | 2 | 3 | 4 | 5 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 21 | 22 | 23 | 25 | 26 | 27 | 32 | 33 | 34 | 35 | 36 | 39
`{"type":"arduino_digital_read","fields":{"PIN":"0"}}`

### arduino_digital_write
statement. Digital Write Pin GPIO0 (PWM) Value LOW - Write a digital output value to the selected pin; accepts a boolean, number, or variable
inputs: VALUE (value Boolean|Number|String)
fields: PIN = 0 | 1 | 2 | 3 | 4 | 5 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 21 | 22 | 23 | 25 | 26 | 27 | 32 | 33 | 34 | 35 | 36 | 39
`{"type":"arduino_digital_write","fields":{"PIN":"0"},"inputs":{"VALUE":{"shadow":{"type":"arduino_level","fields":{"LEVEL":"LOW"}}}}}`

### arduino_level
value Boolean|Number. HIGH - Arduino HIGH (1) or LOW (0) constant
fields: LEVEL = HIGH | LOW
`{"type":"arduino_level","fields":{"LEVEL":"HIGH"}}`

### arduino_pin_mode
statement. set Pin GPIO0 (PWM) Mode INPUT - Set the selected pin to input or output mode
fields: MODE = INPUT | OUTPUT; PIN = 0 | 1 | 2 | 3 | 4 | 5 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 21 | 22 | 23 | 25 | 26 | 27 | 32 | 33 | 34 | 35 | 36 | 39
`{"type":"arduino_pin_mode","fields":{"PIN":"0","MODE":"INPUT"}}`

### arduino_pullup
statement. Enable Internal Pullup Pin GPIO0 (PWM) - Enable Internal Pullup
fields: PIN = 0 | 1 | 2 | 3 | 4 | 5 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 21 | 22 | 23 | 25 | 26 | 27 | 32 | 33
`{"type":"arduino_pullup","fields":{"PIN":"0"}}`

### arduino_setup_loop
root. Setup ? Loop ? - Basic structure of an Arduino program: setup runs once, then loop repeats
inputs: LOOP (statements), SETUP (statements)
`{"type":"arduino_setup_loop"}`

### esp32_pwm_setup
statement. ESP32 PWM Setup Frequency 75000 Hz Resolution 8 bit (0-255) - Set PWM resolution, affects output precision. Note: frequency × 2^resolution ≤ 80,000,000
fields: FREQUENCY = number from 1 up to 80000; RESOLUTION = 8 | 10 | 12 | 13 | 14 | 15 | 16
`{"type":"esp32_pwm_setup","fields":{"FREQUENCY":75000,"RESOLUTION":"8"}}`

### variables_set
statement. set item to ? - Sets this variable to be equal to the input.
inputs: VALUE (value)
`{"type":"variables_set","fields":{"VAR":{"id":"your-variable-id"}}}`

### arduino_function
root. Create Function myFunction : ?
inputs: STACK (statements)
`{"type":"arduino_function","extraState":{"version":1,"arguments":[],"argumentTypes":[]},"fields":{"NAME":"myFunction"}}`

### arduino_function_call
statement. Call myFunction - Call a custom function
`{"type":"arduino_function_call","extraState":{"version":1,"name":"myFunction","arguments":[],"argumentTypes":[]}}`

### controls_if
statement. if ? then ? - If a value is true, then do some statements.
inputs: DO0 (statements), IF0 (value Boolean)
`{"type":"controls_if"}`

### logic_boolean
value Boolean. true - Returns either true or false.
fields: BOOL = FALSE | TRUE
`{"type":"logic_boolean","fields":{"BOOL":"TRUE"}}`

### logic_compare
value Boolean. ? = ? - Return true if both inputs equal each other.
inputs: A (value), B (value)
fields: OP = EQ | GT | GTE | LT | LTE | NEQ
`{"type":"logic_compare","fields":{"OP":"EQ"}}`

### logic_negate
value Boolean. not ? - Returns true if the input is false. Returns false if the input is true.
inputs: BOOL (value Boolean)
`{"type":"logic_negate"}`

### logic_operation
value Boolean. ? and ? - Return true if both inputs are true.
inputs: A (value Boolean), B (value Boolean)
fields: OP = AND | OR
`{"type":"logic_operation","fields":{"OP":"AND"}}`

### logic_ternary
value. test ? if true ? if false ? - Check the condition in 'test'. If the condition is true, returns the 'if true' value; otherwise returns the 'if false' value.
inputs: ELSE (value), IF (value Boolean), THEN (value)
`{"type":"logic_ternary"}`

### controls_duration
statement. Repeat for time 1000 milliseconds do ? - Repeat the blocks inside for the specified time
inputs: DO (statements), DURATION (value Number)
`{"type":"controls_duration","inputs":{"DURATION":{"shadow":{"type":"math_number","fields":{"NUM":1000}}}}}`

### controls_for
statement. count with i from ? to ? by ? do ? - Count from the start number to the end number by the specified interval.
inputs: BY (value Number), DO (statements), FROM (value Number), TO (value Number)
`{"type":"controls_for","fields":{"VAR":{"id":"your-variable-id"}},"inputs":{"FROM":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"TO":{"shadow":{"type":"math_number","fields":{"NUM":10}}},"BY":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### controls_forEach
statement. for each item i in list ? do ? - For each item in a list, set the variable 'i' to the item, and then do some statements.
inputs: DO (statements), LIST (value Array)
`{"type":"controls_forEach","fields":{"VAR":{"id":"your-variable-id"}}}`

### controls_forever
statement. repeat forever ? - Keep repeating the blocks inside until the program stops.
inputs: DO (statements)
`{"type":"controls_forever"}`

### controls_repeat_ext
statement. repeat ? times do ? - Repeat some statements several times.
inputs: DO (statements), TIMES (value Number)
`{"type":"controls_repeat_ext","inputs":{"TIMES":{"shadow":{"type":"math_number","fields":{"NUM":10}}}}}`

### controls_whileUntil
statement. repeat while ? do ? - While a value is true, then do some statements.
inputs: BOOL (value Boolean), DO (statements)
fields: MODE = UNTIL | WHILE
`{"type":"controls_whileUntil","fields":{"MODE":"WHILE"}}`

### singular_flow_statements
statement. break out of loop - Break out of the loop or continue with the next iteration.
fields: FLOW = BREAK | CONTINUE
`{"type":"singular_flow_statements","fields":{"FLOW":"BREAK"}}`

### servo_move
statement. Rotate Servo Motor myServo Angle ? - Rotate servo motor to specific angle
inputs: ANGLE (value Number)
fields: VAR = the name set in the setup block; write the same name in extraState.servo
`{"type":"servo_move","extraState":{"servo":"myServo"},"fields":{"VAR":"myServo"},"inputs":{"ANGLE":{"shadow":{"type":"math_number","fields":{"NUM":90}}}}}`

### servo_setup
statement. Setup Servo Motor myServo Pin GPIO0 (PWM) - Declare servo motor variable and set pin
fields: PIN = 0 | 1 | 2 | 3 | 4 | 5 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 21 | 22 | 23 | 25 | 26 | 27 | 32 | 33
`{"type":"servo_setup","fields":{"VAR":"myServo","PIN":"0"}}`

### servo_stop
statement. Stop Servo Motor myServo - Stop servo motor signal output
fields: VAR = the name set in the setup block; write the same name in extraState.servo
`{"type":"servo_stop","extraState":{"servo":"myServo"},"fields":{"VAR":"myServo"}}`

### ultrasonic_read
value Number. Read Ultrasonic Distance (cm) - Read distance measured by ultrasonic sensor in centimeters.
`{"type":"ultrasonic_read"}`

### ultrasonic_sensor
statement. Ultrasonic Sensor Trig Pin GPIO0 (PWM) Echo Pin GPIO0 (PWM) Use Hardware Interrupt false - Configure ultrasonic sensor with Trig and Echo pins. Optional hardware interrupt for better accuracy.
fields: ECHO_PIN, TRIG_PIN = 0 | 1 | 2 | 3 | 4 | 5 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 21 | 22 | 23 | 25 | 26 | 27 | 32 | 33 | 34 | 35 | 36 | 39
`{"type":"ultrasonic_sensor","fields":{"TRIG_PIN":"0","ECHO_PIN":"0","USE_INTERRUPT":false}}`

### ultrasonic_trigger
statement. Trigger ultrasonic measurement - Send a trigger pulse to the ultrasonic sensor. Use it in interrupt mode to start a measurement manually.
`{"type":"ultrasonic_trigger"}`

### math_arithmetic
value Number. ? + ? - Return the sum of the two numbers.
inputs: A (value Number), B (value Number)
fields: OP = ADD | DIVIDE | MINUS | MULTIPLY | POWER
`{"type":"math_arithmetic","fields":{"OP":"ADD"},"inputs":{"A":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"B":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### math_constrain
value Number. constrain ? low ? high ? - Constrain a number to be between the specified limits (inclusive).
inputs: HIGH (value Number), LOW (value Number), VALUE (value Number)
`{"type":"math_constrain","inputs":{"VALUE":{"shadow":{"type":"math_number","fields":{"NUM":50}}},"LOW":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"HIGH":{"shadow":{"type":"math_number","fields":{"NUM":100}}}}}`

### math_map
value Number. map ? (? , ? → ? , ?) - Re-maps a number from one range to another. For example, map(value, 0, 1023, 0, 255) will scale an analog input to 8-bit PWM output.
inputs: FROM_HIGH (value Number), FROM_LOW (value Number), TO_HIGH (value Number), TO_LOW (value Number), VALUE (value Number)
`{"type":"math_map","inputs":{"VALUE":{"shadow":{"type":"math_number","fields":{"NUM":512}}},"FROM_LOW":{"shadow":{"type":"math_number","fields":{"NUM":0}}},"FROM_HIGH":{"shadow":{"type":"math_number","fields":{"NUM":1023}}},"TO_LOW":{"shadow":{"type":"math_number","fields":{"NUM":0}}},"TO_HIGH":{"shadow":{"type":"math_number","fields":{"NUM":255}}}}}`

### math_modulo
value Number. remainder of ? ÷ ? - Return the remainder from dividing the two numbers.
inputs: DIVIDEND (value Number), DIVISOR (value Number)
`{"type":"math_modulo","inputs":{"DIVIDEND":{"shadow":{"type":"math_number","fields":{"NUM":64}}},"DIVISOR":{"shadow":{"type":"math_number","fields":{"NUM":10}}}}}`

### math_random_float
value Number. random fraction - Return a random fraction between 0.0 (inclusive) and 1.0 (exclusive).
`{"type":"math_random_float"}`

### math_random_int
value Number. random integer from ? to ? - Return a random integer between the two specified limits, inclusive.
inputs: FROM (value Number), TO (value Number)
`{"type":"math_random_int","inputs":{"FROM":{"shadow":{"type":"math_number","fields":{"NUM":1}}},"TO":{"shadow":{"type":"math_number","fields":{"NUM":100}}}}}`

### math_round
value Number. round ? - Round a number up or down.
inputs: NUM (value Number)
fields: OP = ROUND | ROUNDDOWN | ROUNDUP
`{"type":"math_round","fields":{"OP":"ROUND"},"inputs":{"NUM":{"shadow":{"type":"math_number","fields":{"NUM":3.1}}}}}`

### math_single
value Number. square root ? - Return the square root of a number.
inputs: NUM (value Number)
fields: OP = ABS | EXP | LN | LOG10 | NEG | POW10 | ROOT
`{"type":"math_single","fields":{"OP":"ROOT"},"inputs":{"NUM":{"shadow":{"type":"math_number","fields":{"NUM":9}}}}}`

### text_join
value String. create text with ? ? - Create a piece of text by joining together any number of items.
inputs: ADD0 (value), ADD1 (value)
`{"type":"text_join","extraState":{"itemCount":2}}`

### text_print
statement. print ? true newline - Show text in the serial monitor
inputs: TEXT (value)
`{"type":"text_print","fields":{"NEW_LINE":true},"inputs":{"TEXT":{"shadow":{"type":"text","fields":{"TEXT":"abc"}}}}}`

### text_to_number
value Number. Text to Number ? Integer - Convert text to number (invalid input returns 0)
inputs: TEXT (value String)
fields: TYPE = FLOAT | INT
`{"type":"text_to_number","fields":{"TYPE":"INT"},"inputs":{"TEXT":{"shadow":{"type":"text","fields":{"TEXT":"123"}}}}}`

### to_string
value String. To String ? - Convert number or boolean to string
inputs: VALUE (value Number|Boolean)
`{"type":"to_string","inputs":{"VALUE":{"shadow":{"type":"math_number","fields":{"NUM":123}}}}}`

## More blocks

Their JSON is in [esp32-more.md](esp32-more.md): encoder_pid_compute, encoder_pid_reset, encoder_pid_setup, encoder_read, encoder_reset, encoder_setup, esp32_mqtt_connect, esp32_mqtt_get_message, esp32_mqtt_get_topic, esp32_mqtt_loop, esp32_mqtt_publish, esp32_mqtt_setup, esp32_mqtt_status, esp32_mqtt_subscribe, esp32_rc_get_joystick, esp32_rc_get_joystick_mapped, esp32_rc_is_button_pressed, esp32_rc_is_connected, esp32_rc_receiver_init, esp32_rc_wait_connection, esp32_wifi_connect, esp32_wifi_disconnect, esp32_wifi_get_ip, esp32_wifi_get_rssi, esp32_wifi_get_ssid, esp32_wifi_scan, esp32_wifi_status, lists_create_with, lists_getIndex, lists_getSublist, lists_indexOf, lists_isEmpty, lists_length, lists_repeat, lists_reverse, lists_setIndex, lists_sort, lists_split, logic_null, math_atan2, math_constant, math_number_property, math_on_list, math_trig, seven_segment_display, seven_segment_pins, text_append, text_charAt, text_count, text_getSubstring, text_indexOf, text_isEmpty, text_length, text_prompt_ext, text_reverse, threshold_function_read, threshold_function_setup

## Vision sensor blocks

Their JSON is in [esp32-vision.md](esp32-vision.md): huskylens_count_arrows, huskylens_count_blocks, huskylens_count_blocks_id, huskylens_forget, huskylens_get_arrow_info, huskylens_get_block_id, huskylens_get_block_info, huskylens_init_i2c, huskylens_init_uart, huskylens_is_learned, huskylens_learn, huskylens_request, huskylens_request_blocks_id, huskylens_set_algorithm, pixetto_apriltag_detect, pixetto_color_detect, pixetto_face_detect, pixetto_get_func_id, pixetto_get_position, pixetto_get_type_id, pixetto_handwritten_digit, pixetto_init, pixetto_is_detected, pixetto_neural_network, pixetto_road_detect, pixetto_set_mode, pixetto_shape_detect
