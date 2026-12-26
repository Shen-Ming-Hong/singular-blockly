# Blocks for board `cyberbrick`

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

### cyberbrick_delay_ms
statement. Delay ? ms - Pause program execution for specified milliseconds
inputs: TIME (value Number)
`{"type":"cyberbrick_delay_ms","inputs":{"TIME":{"shadow":{"type":"math_number","fields":{"NUM":1000}}}}}`

### cyberbrick_delay_s
statement. Delay ? seconds - Pause program execution for specified seconds
inputs: TIME (value Number)
`{"type":"cyberbrick_delay_s","inputs":{"TIME":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### cyberbrick_gpio_read
value Boolean. Read GPIO GPIO 0 - Read digital value from GPIO pin (returns 0 or 1)
fields: PIN = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10
`{"type":"cyberbrick_gpio_read","fields":{"PIN":"0"}}`

### cyberbrick_gpio_set
statement. Set GPIO GPIO 0 to ? - Set GPIO pin to HIGH or LOW
inputs: VALUE (value Boolean)
fields: PIN = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10
`{"type":"cyberbrick_gpio_set","fields":{"PIN":"0"},"inputs":{"VALUE":{"shadow":{"type":"logic_boolean","fields":{"BOOL":"TRUE"}}}}}`

### cyberbrick_led_digital
statement. Set onboard LED (digital) R ON G ON B ON - Set the onboard LED channels ON or OFF
fields: B_STATE, G_STATE, R_STATE = OFF | ON
`{"type":"cyberbrick_led_digital","fields":{"R_STATE":"ON","G_STATE":"ON","B_STATE":"ON"}}`

### cyberbrick_led_off
statement. Turn Off LED - Turn off the onboard LED
`{"type":"cyberbrick_led_off"}`

### cyberbrick_led_set_color
statement. Set onboard LED color R ? G ? B ? - Set the onboard LED (GPIO8) color using RGB values (0-255)
inputs: BLUE (value Number), GREEN (value Number), RED (value Number)
`{"type":"cyberbrick_led_set_color","inputs":{"RED":{"shadow":{"type":"math_number","fields":{"NUM":255}}},"GREEN":{"shadow":{"type":"math_number","fields":{"NUM":0}}},"BLUE":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### cyberbrick_ticks_diff
value Number. Time difference now ? - start ? - Calculate milliseconds between now and start
inputs: NOW (value Number), START (value Number)
`{"type":"cyberbrick_ticks_diff","inputs":{"NOW":{"shadow":{"type":"cyberbrick_ticks_ms"}},"START":{"shadow":{"type":"variables_get","fields":{"VAR":{"id":"your-variable-id"}}}}}}`

### cyberbrick_ticks_ms
value Number. Get current milliseconds - Get current millisecond ticks
`{"type":"cyberbrick_ticks_ms"}`

### micropython_main
root. Main Program ? - CyberBrick main program entry point. All code should be placed inside this block.
inputs: MAIN (statements)
`{"type":"micropython_main"}`

### x11_led_digital
statement. LED strip D1 index 1 pixel R ON G ON B ON - Set X11 LED strip channel states ON or OFF
fields: B_STATE, G_STATE, R_STATE = OFF | ON; INDEX = 0 | 1 | 2 | 3 | all; PORT = 20 | 21
`{"type":"x11_led_digital","fields":{"PORT":"21","INDEX":"0","R_STATE":"ON","G_STATE":"ON","B_STATE":"ON"}}`

### x11_led_set_color
statement. LED strip D1 index 1 pixel R ? G ? B ? - Set LED strip pixel color (index 0=first pixel, or all)
inputs: BLUE (value Number), GREEN (value Number), RED (value Number)
fields: INDEX = 0 | 1 | 2 | 3 | all; PORT = 20 | 21
`{"type":"x11_led_set_color","fields":{"PORT":"21","INDEX":"0"},"inputs":{"RED":{"shadow":{"type":"math_number","fields":{"NUM":255}}},"GREEN":{"shadow":{"type":"math_number","fields":{"NUM":0}}},"BLUE":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### x11_motor_speed
statement. Set motor M1 speed ? - Set DC motor speed (-2048 to 2048, negative=reverse)
inputs: SPEED (value Number)
fields: PORT = 1 | 2
`{"type":"x11_motor_speed","fields":{"PORT":"1"},"inputs":{"SPEED":{"shadow":{"type":"math_number","fields":{"NUM":1024}}}}}`

### x11_motor_stop
statement. Stop motor M1 - Stop the specified motor
fields: PORT = 1 | 2
`{"type":"x11_motor_stop","fields":{"PORT":"1"}}`

### x11_servo_180_angle
statement. Set servo S1 angle ? ° - Set 180° servo angle (0-180 degrees)
inputs: ANGLE (value Number)
fields: PORT = 1 | 2 | 3 | 4
`{"type":"x11_servo_180_angle","fields":{"PORT":"1"},"inputs":{"ANGLE":{"shadow":{"type":"math_number","fields":{"NUM":90}}}}}`

### x11_servo_360_speed
statement. Set servo S1 speed ? % - Set 360° continuous rotation servo speed (-100 to 100, negative=reverse)
inputs: SPEED (value Number)
fields: PORT = 1 | 2 | 3 | 4
`{"type":"x11_servo_360_speed","fields":{"PORT":"1"},"inputs":{"SPEED":{"shadow":{"type":"math_number","fields":{"NUM":50}}}}}`

### x11_servo_stop
statement. Stop servo S1 - Stop the specified servo
fields: PORT = 1 | 2 | 3 | 4
`{"type":"x11_servo_stop","fields":{"PORT":"1"}}`

### x12_get_joystick
value Number. Joystick L1 value - Read joystick ADC value (0-4095)
fields: CHANNEL = 0 | 1 | 2 | 3 | 4 | 5
`{"type":"x12_get_joystick","fields":{"CHANNEL":"0"}}`

### x12_get_joystick_mapped
value Number. Joystick L1 map to ? ~ ? - Read joystick and map to specified range
inputs: MAX (value Number), MIN (value Number)
fields: CHANNEL = 0 | 1 | 2 | 3 | 4 | 5
`{"type":"x12_get_joystick_mapped","fields":{"CHANNEL":"0"},"inputs":{"MIN":{"shadow":{"type":"math_number","fields":{"NUM":-100}}},"MAX":{"shadow":{"type":"math_number","fields":{"NUM":100}}}}}`

### x12_is_button_pressed
value Boolean. Button K1 pressed? - Check if button is pressed
fields: BUTTON = 6 | 7 | 8 | 9
`{"type":"x12_is_button_pressed","fields":{"BUTTON":"6"}}`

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

Their JSON is in [cyberbrick-more.md](cyberbrick-more.md): cyberbrick_wifi_connect, cyberbrick_wifi_disconnect, cyberbrick_wifi_get_ip, cyberbrick_wifi_is_connected, lists_create_with, lists_getIndex, lists_getSublist, lists_indexOf, lists_isEmpty, lists_length, lists_repeat, lists_reverse, lists_setIndex, lists_sort, lists_split, logic_null, math_atan2, math_constant, math_number_property, math_on_list, math_trig, rc_get_joystick, rc_get_joystick_mapped, rc_is_button_pressed, rc_is_connected, rc_master_init, rc_send, rc_slave_init, rc_wait_connection, text_append, text_charAt, text_count, text_getSubstring, text_indexOf, text_isEmpty, text_length, text_prompt_ext, text_reverse
