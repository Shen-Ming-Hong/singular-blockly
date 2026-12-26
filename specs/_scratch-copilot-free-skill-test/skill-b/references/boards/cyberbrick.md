# Blocks for board `cyberbrick`

Every legal block for this board. Copy the JSON line, then change only listed fields and inputs.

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

## cyberbrick_core

### cyberbrick_delay_ms
statement. Delay ? ms — Pause program execution for specified milliseconds
inputs: TIME (value Number)
`{"type":"cyberbrick_delay_ms","inputs":{"TIME":{"shadow":{"type":"math_number","fields":{"NUM":1000}}}}}`

### cyberbrick_delay_s
statement. Delay ? seconds — Pause program execution for specified seconds
inputs: TIME (value Number)
`{"type":"cyberbrick_delay_s","inputs":{"TIME":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### cyberbrick_gpio_read
value:Boolean. Read GPIO GPIO 0 — Read digital value from GPIO pin (returns 0 or 1)
fields: PIN = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10
`{"type":"cyberbrick_gpio_read","fields":{"PIN":"0"}}`

### cyberbrick_gpio_set
statement. Set GPIO GPIO 0 to ? — Set GPIO pin to HIGH or LOW
inputs: VALUE (value Boolean)
fields: PIN = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10
`{"type":"cyberbrick_gpio_set","fields":{"PIN":"0"},"inputs":{"VALUE":{"shadow":{"type":"logic_boolean","fields":{"BOOL":"TRUE"}}}}}`

### cyberbrick_led_digital
statement. Set onboard LED (digital) R ON G ON B ON — Set the onboard LED channels ON or OFF
fields: B_STATE, G_STATE, R_STATE = OFF | ON
`{"type":"cyberbrick_led_digital","fields":{"R_STATE":"ON","G_STATE":"ON","B_STATE":"ON"}}`

### cyberbrick_led_off
statement. Turn Off LED — Turn off the onboard LED
`{"type":"cyberbrick_led_off"}`

### cyberbrick_led_set_color
statement. Set onboard LED color R ? G ? B ? — Set the onboard LED (GPIO8) color using RGB values (0-255)
inputs: BLUE (value Number), GREEN (value Number), RED (value Number)
`{"type":"cyberbrick_led_set_color","inputs":{"RED":{"shadow":{"type":"math_number","fields":{"NUM":255}}},"GREEN":{"shadow":{"type":"math_number","fields":{"NUM":0}}},"BLUE":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### cyberbrick_ticks_diff
value:Number. Time difference now ? - start ? — Calculate milliseconds between now and start
inputs: NOW (value Number), START (value Number)
`{"type":"cyberbrick_ticks_diff","inputs":{"NOW":{"shadow":{"type":"cyberbrick_ticks_ms"}},"START":{"shadow":{"type":"variables_get","fields":{"VAR":"start"}}}}}`

### cyberbrick_ticks_ms
value:Number. Get current milliseconds — Get current millisecond ticks
`{"type":"cyberbrick_ticks_ms"}`

### micropython_main
root. Main Program ? — CyberBrick main program entry point. All code should be placed inside this block.
inputs: MAIN (statements)
`{"type":"micropython_main"}`

### variables_get
value. item — Returns the value of this variable.
`{"type":"variables_get","fields":{"VAR":{"name":"item","type":""}}}`

## cyberbrick_wifi

### cyberbrick_wifi_connect
statement. Connect WiFi SSID ? Password ? — Connect to specified WiFi network
inputs: PASSWORD (value String), SSID (value String)
`{"type":"cyberbrick_wifi_connect","inputs":{"SSID":{"shadow":{"type":"text","fields":{"TEXT":"WiFi_Name"}}},"PASSWORD":{"shadow":{"type":"text","fields":{"TEXT":"password"}}}}}`

### cyberbrick_wifi_disconnect
statement. Disconnect WiFi — Disconnect from current WiFi network
`{"type":"cyberbrick_wifi_disconnect"}`

### cyberbrick_wifi_get_ip
value:String. Get IP address — Get current IP address
`{"type":"cyberbrick_wifi_get_ip"}`

### cyberbrick_wifi_is_connected
value:Boolean. WiFi connected? — Check if WiFi is connected
`{"type":"cyberbrick_wifi_is_connected"}`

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

## cyberbrick_rc

### rc_get_joystick
value:Number. RC joystick L1 — Read remote joystick value (0-4095), 2048 is center
fields: CHANNEL = 0 | 1 | 2 | 3 | 4 | 5
`{"type":"rc_get_joystick","fields":{"CHANNEL":"0"}}`

### rc_get_joystick_mapped
value:Number. RC joystick L1 map to ? ~ ? — Read remote joystick and map to specified range
inputs: MAX (value Number), MIN (value Number)
fields: CHANNEL = 0 | 1 | 2 | 3 | 4 | 5
`{"type":"rc_get_joystick_mapped","fields":{"CHANNEL":"0"},"inputs":{"MIN":{"shadow":{"type":"math_number","fields":{"NUM":-100}}},"MAX":{"shadow":{"type":"math_number","fields":{"NUM":100}}}}}`

### rc_is_button_pressed
value:Boolean. RC button K1 pressed? — Check if remote button is pressed
fields: BUTTON = 0 | 1 | 2 | 3
`{"type":"rc_is_button_pressed","fields":{"BUTTON":"0"}}`

### rc_is_connected
value:Boolean. RC connected? — Check if data received within 1500ms
`{"type":"rc_is_connected"}`

### rc_master_init
statement. Initialize RC transmitter Pair ID ? Channel 1 — Initialize RC transmitter with pair ID (1-255) and channel (1-11). Channel note: if both devices connect to the same Wi-Fi, RC uses the Wi-Fi channel; if neither has Wi-Fi, RC uses the configured channel.
inputs: PAIR_ID (value Number)
`{"type":"rc_master_init","fields":{"CHANNEL":1},"inputs":{"PAIR_ID":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### rc_send
statement. Send RC data — Read X12 joystick/button data and send to receiver
`{"type":"rc_send"}`

### rc_slave_init
statement. Initialize RC receiver Pair ID ? Channel 1 — Initialize RC receiver with pair ID (1-255) and channel (1-11). Channel note: if both devices connect to the same Wi-Fi, RC uses the Wi-Fi channel; if neither has Wi-Fi, RC uses the configured channel.
inputs: PAIR_ID (value Number)
`{"type":"rc_slave_init","fields":{"CHANNEL":1},"inputs":{"PAIR_ID":{"shadow":{"type":"math_number","fields":{"NUM":1}}}}}`

### rc_wait_connection
statement. Wait for pairing up to 30 seconds — Wait for transmitter connection, LED flashes blue, continues after timeout
`{"type":"rc_wait_connection","fields":{"TIMEOUT":30}}`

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

## variables

### variables_set
statement. set item to ? — Sets this variable to be equal to the input.
inputs: VALUE (value)
`{"type":"variables_set","fields":{"VAR":{"name":"item","type":""}}}`

## cyberbrick_x11

### x11_led_digital
statement. LED strip D1 index 1 pixel R ON G ON B ON — Set X11 LED strip channel states ON or OFF
fields: B_STATE, G_STATE, R_STATE = OFF | ON; INDEX = 0 | 1 | 2 | 3 | all; PORT = 20 | 21
`{"type":"x11_led_digital","fields":{"PORT":"21","INDEX":"0","R_STATE":"ON","G_STATE":"ON","B_STATE":"ON"}}`

### x11_led_set_color
statement. LED strip D1 index 1 pixel R ? G ? B ? — Set LED strip pixel color (index 0=first pixel, or all)
inputs: BLUE (value Number), GREEN (value Number), RED (value Number)
fields: INDEX = 0 | 1 | 2 | 3 | all; PORT = 20 | 21
`{"type":"x11_led_set_color","fields":{"PORT":"21","INDEX":"0"},"inputs":{"RED":{"shadow":{"type":"math_number","fields":{"NUM":255}}},"GREEN":{"shadow":{"type":"math_number","fields":{"NUM":0}}},"BLUE":{"shadow":{"type":"math_number","fields":{"NUM":0}}}}}`

### x11_motor_speed
statement. Set motor M1 speed ? — Set DC motor speed (-2048 to 2048, negative=reverse)
inputs: SPEED (value Number)
fields: PORT = 1 | 2
`{"type":"x11_motor_speed","fields":{"PORT":"1"},"inputs":{"SPEED":{"shadow":{"type":"math_number","fields":{"NUM":1024}}}}}`

### x11_motor_stop
statement. Stop motor M1 — Stop the specified motor
fields: PORT = 1 | 2
`{"type":"x11_motor_stop","fields":{"PORT":"1"}}`

### x11_servo_180_angle
statement. Set servo S1 angle ? ° — Set 180° servo angle (0-180 degrees)
inputs: ANGLE (value Number)
fields: PORT = 1 | 2 | 3 | 4
`{"type":"x11_servo_180_angle","fields":{"PORT":"1"},"inputs":{"ANGLE":{"shadow":{"type":"math_number","fields":{"NUM":90}}}}}`

### x11_servo_360_speed
statement. Set servo S1 speed ? % — Set 360° continuous rotation servo speed (-100 to 100, negative=reverse)
inputs: SPEED (value Number)
fields: PORT = 1 | 2 | 3 | 4
`{"type":"x11_servo_360_speed","fields":{"PORT":"1"},"inputs":{"SPEED":{"shadow":{"type":"math_number","fields":{"NUM":50}}}}}`

### x11_servo_stop
statement. Stop servo S1 — Stop the specified servo
fields: PORT = 1 | 2 | 3 | 4
`{"type":"x11_servo_stop","fields":{"PORT":"1"}}`

## cyberbrick_x12

### x12_get_joystick
value:Number. Joystick L1 value — Read joystick ADC value (0-4095)
fields: CHANNEL = 0 | 1 | 2 | 3 | 4 | 5
`{"type":"x12_get_joystick","fields":{"CHANNEL":"0"}}`

### x12_get_joystick_mapped
value:Number. Joystick L1 map to ? ~ ? — Read joystick and map to specified range
inputs: MAX (value Number), MIN (value Number)
fields: CHANNEL = 0 | 1 | 2 | 3 | 4 | 5
`{"type":"x12_get_joystick_mapped","fields":{"CHANNEL":"0"},"inputs":{"MIN":{"shadow":{"type":"math_number","fields":{"NUM":-100}}},"MAX":{"shadow":{"type":"math_number","fields":{"NUM":100}}}}}`

### x12_is_button_pressed
value:Boolean. Button K1 pressed? — Check if button is pressed
fields: BUTTON = 6 | 7 | 8 | 9
`{"type":"x12_is_button_pressed","fields":{"BUTTON":"6"}}`
